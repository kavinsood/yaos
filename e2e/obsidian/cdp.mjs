// Raw Chrome DevTools Protocol client for real Obsidian desktop (started with --remote-debugging-port). No puppeteer,
// no mocks: one WebSocket per page target, flattened sessions for its workers (the YAOS engine runs in a Blob worker).
//
//   node e2e/obsidian/cdp.mjs eval [--title <substr>] '<js expression>'   evaluate in a window (awaits promises)
//   node e2e/obsidian/cdp.mjs console [--title <substr>] --out <file>     record console + exceptions (page + workers)
//   node e2e/obsidian/cdp.mjs targets                                     list targets
// Read at each call: a process may drive several devices (bench.mjs sets the port per device).
const envPort = () => Number(process.env.OBSIDIAN_CDP_PORT ?? 9222);

export async function listTargets(port = envPort()) {
	const res = await fetch(`http://127.0.0.1:${port}/json/list`);
	return res.json();
}

/** Browser.close ends its own transport, often without a WebSocket close frame. Resolve once the command is sent;
 * the caller verifies the app actually exits. Only errors BEFORE sending are connection failures. */
export async function closeBrowser(port = envPort(), timeoutMs = 30_000) {
	const version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) })).json();
	const ws = new WebSocket(version.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => {
		let sent = false;
		const fail = (message) => { clearTimeout(timer); reject(new Error(message)); };
		const timer = setTimeout(() => { ws.close(); fail(`CDP Browser.close: socket did not open on ${port}`); }, timeoutMs);
		ws.onerror = () => { if (!sent) fail(`CDP Browser.close: connection failed on ${port}`); };
		ws.onclose = () => { if (!sent) fail(`CDP Browser.close: socket closed before sending on ${port}`); };
		ws.onopen = () => {
			try {
				ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
				sent = true;
				clearTimeout(timer);
				resolve();
			} catch (e) { clearTimeout(timer); ws.close(); reject(e); }
		};
	});
}

/** Connects to the first page target whose title contains `title` (default: any Obsidian window). */
export async function connect({ title = "", port = envPort() } = {}) {
	const targets = await listTargets(port);
	const page = targets.find((t) => t.type === "page" && t.title.includes(title) && t.url.startsWith("app://obsidian.md"));
	if (!page) throw new Error(`no Obsidian page target matching ${JSON.stringify(title)}: ${targets.map((t) => t.title).join(" | ")}`);
	const ws = new WebSocket(page.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
	let nextId = 1;
	const pending = new Map();
	const listeners = new Set();
	ws.onmessage = (ev) => {
		const msg = JSON.parse(ev.data);
		if (msg.id !== undefined && pending.has(msg.id)) {
			const { resolve, reject } = pending.get(msg.id);
			pending.delete(msg.id);
			if (msg.error) reject(new Error(`${msg.error.message}${msg.error.data ? `: ${msg.error.data}` : ""}`));
			else resolve(msg.result);
			return;
		}
		for (const l of listeners) l(msg);
	};
	const closed = new Promise((resolve) => { ws.onclose = resolve; });
	// Every call answers or fails: a renderer that died (the page target stays listed) never answers, and an unattended
	// run must not hang on it.
	function send(method, params = {}, sessionId, { timeoutMs = 180_000 } = {}) {
		const id = nextId++;
		ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP ${method}: no answer in ${timeoutMs} ms (renderer gone?)`)); }, timeoutMs);
			pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
		});
	}
	async function evaluate(expression, { sessionId, timeoutMs = 60_000 } = {}) {
		const r = await send("Runtime.evaluate", {
			expression, awaitPromise: true, returnByValue: true, userGesture: true, timeout: timeoutMs,
		}, sessionId, { timeoutMs: timeoutMs + 30_000 });
		if (r.exceptionDetails) {
			const d = r.exceptionDetails;
			throw new Error(`page exception: ${d.exception?.description ?? d.text}`);
		}
		return r.result.value;
	}
	return {
		page, send, evaluate, closed,
		on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
		close() { ws.close(); },
	};
}

function arg(name, fallback) {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : fallback;
}

async function main() {
	const cmd = process.argv[2];
	if (cmd === "targets") {
		for (const t of await listTargets()) console.log(t.type, JSON.stringify(t.title), t.url.slice(0, 100));
		return;
	}
	const title = arg("--title", "");
	if (cmd === "eval") {
		const expr = process.argv[process.argv.length - 1];
		const c = await connect({ title });
		try {
			const v = await c.evaluate(expr);
			console.log(typeof v === "string" ? v : JSON.stringify(v, null, 1));
		} finally { c.close(); }
		return;
	}
	if (cmd === "console") {
		const { appendFileSync } = await import("node:fs");
		const out = arg("--out", "/tmp/obsidian-console.log");
		const c = await connect({ title });
		const names = new Map(); // sessionId -> label
		const write = (who, line) => appendFileSync(out, `${new Date().toISOString()} [${who}] ${line}\n`);
		const fmt = (args) => args.map((a) => a.value !== undefined ? (typeof a.value === "string" ? a.value : JSON.stringify(a.value)) : (a.description ?? a.type)).join(" ");
		c.on((msg) => {
			const who = msg.sessionId ? (names.get(msg.sessionId) ?? "worker") : "page";
			if (msg.method === "Runtime.consoleAPICalled") write(who, `${msg.params.type}: ${fmt(msg.params.args)}`);
			else if (msg.method === "Runtime.exceptionThrown") write(who, `EXCEPTION: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
			else if (msg.method === "Target.attachedToTarget") {
				const { sessionId, targetInfo } = msg.params;
				names.set(sessionId, `${targetInfo.type}:${targetInfo.url.slice(0, 40)}`);
				write("cdp", `attached ${targetInfo.type} ${targetInfo.url.slice(0, 80)}`);
				void c.send("Runtime.enable", {}, sessionId).then(() => c.send("Runtime.runIfWaitingForDebugger", {}, sessionId)).catch(() => {});
			} else if (msg.method === "Target.detachedFromTarget") write("cdp", `detached ${names.get(msg.params.sessionId) ?? msg.params.sessionId}`);
		});
		await c.send("Runtime.enable");
		await c.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
		write("cdp", `recording ${c.page.title}`);
		await c.closed;
		write("cdp", "page socket closed");
		return;
	}
	console.error("usage: cdp.mjs targets | eval [--title t] '<js>' | console [--title t] --out <file>");
	process.exit(2);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
