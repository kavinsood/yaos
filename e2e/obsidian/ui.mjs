// Real input for Obsidian over raw CDP: mouse presses at element centres, key events and text insertion, the way a
// person drives the app. Element lookup runs in the page; every action goes through Input.* (no element.click()).
import { connect } from "./cdp.mjs";

let pointerSequence = 0;
/** Resolve an actual DOM node, measure it afresh after hover, and dispatch one native click.
 * Coordinates are an implementation detail of CDP Input, never caller-supplied pixels.
 * A moved/covered node or wrong pointer receiver fails; the action is never retried.
 */
export async function clickDomNode(c, expression, { timeoutMs = 10_000, clickCount = 1, modifiers = 0, button = "left", fractionX = .5, fractionY = .5, allowDetachOnPress = false } = {}) {
	if (![fractionX, fractionY].every(n => Number.isFinite(n) && n > 0 && n < 1)) throw new Error("DOM click fractions must be inside the target");
	const deadline = Date.now() + timeoutMs, token = `__yaosPointer${++pointerSequence}`;
	let objectId;
	try {
		// Readiness polling sends no input and does not retry a failed action.
		for (;;) {
			const found = await c.send("Runtime.evaluate", { expression: `(${expression})`, returnByValue: false });
			if (found.exceptionDetails) throw new Error(found.exceptionDetails.exception?.description ?? found.exceptionDetails.text);
			objectId = found.result.objectId;
			if (found.result.subtype === "node" && objectId) break;
			if (objectId) { await c.send("Runtime.releaseObject", { objectId }); objectId = null; }
			if (Date.now() >= deadline) throw new Error(`DOM node not found: ${expression}`);
			await sleep(100);
		}
		await c.send("DOM.scrollIntoViewIfNeeded", { objectId });
		const measure = async () => {
			const measured = await c.send("Runtime.callFunctionOn", { objectId, returnByValue: true,
				functionDeclaration: `function() {
					if (!this.isConnected) throw new Error('DOM click target detached');
					const r=this.getBoundingClientRect(), x=r.left+r.width*${fractionX}, y=r.top+r.height*${fractionY};
					const hit=document.elementFromPoint(x,y);
					if (!r.width || !r.height || !hit || !(hit===this || this.contains(hit))) throw new Error('DOM click target covered or outside viewport');
					return {x,y};
				}` });
			if (measured.exceptionDetails) throw new Error(measured.exceptionDetails.exception?.description ?? measured.exceptionDetails.text);
			return measured.result.value;
		};
		let point = await measure();
		await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point, modifiers });
		await c.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
		point = await measure();
		const installed = await c.send("Runtime.callFunctionOn", { objectId, returnByValue: true,
			functionDeclaration: `function() {
				const target=this, events=[], listener=e=>events.push({type:e.type,matched:e.target===target || target.contains(e.target)});
				window[${JSON.stringify(token)}]={events,listener};
				for(const kind of ['pointerdown','pointerup']) window.addEventListener(kind,listener,true);
			}` });
		if (installed.exceptionDetails) throw new Error("could not record DOM pointer receivers");
		await c.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button, clickCount, modifiers });
		let detachedAfterPress = false;
		if (allowDetachOnPress) {
			const detached = await c.send("Runtime.callFunctionOn", { objectId, returnByValue: true, functionDeclaration: "function(){return !this.isConnected}" });
			if (detached.exceptionDetails) throw new Error("could not verify DOM removal after press");
			detachedAfterPress = detached.result.value === true;
		}
		await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button, clickCount, modifiers });
		const receipt = await c.evaluate(`window[${JSON.stringify(token)}]?.events`);
		// A right press can open the menu before release; its new DOM may receive
		// pointerup. The press must still target the exact requested node.
		// A known close control can remove itself on pointerdown. Only an explicitly
		// opted-in action whose exact node actually detached may omit its release receipt.
		const pressOnly = button === "right" || detachedAfterPress;
		const required = pressOnly ? receipt?.filter(e => e.type === "pointerdown") : receipt;
		if (required?.length !== (pressOnly ? 1 : 2) || required.some(e => !e.matched)) throw new Error("native click missed its DOM target; no retry");
		return { ...point, detachedAfterPress };
	} finally {
		await c.evaluate(`(()=>{const r=window[${JSON.stringify(token)}];if(r)for(const kind of ['pointerdown','pointerup'])window.removeEventListener(kind,r.listener,true);delete window[${JSON.stringify(token)}]})()`).catch(() => {});
		if (objectId) await c.send("Runtime.releaseObject", { objectId }).catch(() => {});
	}
}

const MOD = process.platform === "darwin" ? 4 : 2; // CDP modifier bit: Meta on macOS, Ctrl elsewhere

export async function obsidian(title = "", { port } = {}) {
	const c = await connect({ title, port });
	// Each device is its own real window. Linux uses Openbox on the bench display; focus must come from the window
	// manager, so document.hasFocus() remains an observation rather than CDP focus emulation.
	await c.send("Page.bringToFront");
	const ev = (js) => c.evaluate(js);

	/** Centre of the first visible element matching `selector` whose innerText includes `text` (or any). */
	async function find(selector, text = "", { timeoutMs = 10_000 } = {}) {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			const r = await ev(`(() => {
				const want = ${JSON.stringify(text)};
				for (const el of document.querySelectorAll(${JSON.stringify(selector)})) {
					let b = el.getBoundingClientRect();
					if (b.width === 0 || b.height === 0) continue;
					if (want && !(el.innerText ?? el.value ?? "").includes(want)) continue;
					// Scrolled out of its pane (a person scrolls to it first): bring it into view, then measure.
					const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
					if (!(top && (top === el || el.contains(top)))) { el.scrollIntoView({ block: "center" }); b = el.getBoundingClientRect(); }
					return { x: b.left + b.width / 2, y: b.top + b.height / 2, text: (el.innerText ?? "").slice(0, 80) };
				}
				return null;
			})()`);
			if (r) return r;
			if (Date.now() > deadline) throw new Error(`not found: ${selector} ${JSON.stringify(text)}`);
			await sleep(100);
		}
	}
	const clickNode = (expression, opts = {}) => clickDomNode(c, expression, opts);
	async function click(selector, text = "", opts = {}) {
		return clickNode(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(el=>{const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&(!${JSON.stringify(text)}||(el.innerText??el.value??'').includes(${JSON.stringify(text)}))})`, opts);
	}
	const KEYS = {
		",": { key: ",", code: "Comma", keyCode: 188 },
		Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
		Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
		Escape: { key: "Escape", code: "Escape", keyCode: 27 },
		Tab: { key: "Tab", code: "Tab", keyCode: 9 },
		ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
		ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
		End: { key: "End", code: "End", keyCode: 35 },
		Home: { key: "Home", code: "Home", keyCode: 36 },
	};
	async function press(name, modifiers = 0) {
		const k = KEYS[name] ?? { key: name, code: `Key${name.toUpperCase()}`, keyCode: name.toUpperCase().charCodeAt(0) };
		const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers };
		await c.send("Input.dispatchKeyEvent", { type: modifiers ? "rawKeyDown" : "keyDown", ...base, ...(k.text && !modifiers ? { text: k.text } : {}) });
		await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
	}
	/** Types `text` one character at a time as key events (what CodeMirror sees from a keyboard). */
	async function type(text, { delayMs = 0 } = {}) {
		let first = true;
		for (const ch of text) {
			if (!first && delayMs) await sleep(delayMs);
			first = false;
			if (ch === "\n") await press("Enter");
			else {
				await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, unmodifiedText: ch });
				await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
			}
		}
	}
	async function insertText(text) { await c.send("Input.insertText", { text }); }
	/** Runs a command through the palette, as a user would: Cmd+P, type, Enter. */
	async function palette(query) {
		if (await ev(`!!document.querySelector(".prompt")`)) { await press("Escape"); await sleep(150); }
		await press("p", MOD);
		await find(".prompt-input");
		await insertText(query);
		// The suggestion that is exactly the command, not the top fuzzy match. Obsidian renders a plugin command as a
		// prefix span ("YAOS") and a name span; the ": " between them is CSS, so it is not in innerText.
		const deadline = Date.now() + 10_000;
		for (;;) {
			const p = await ev(`(() => {
				for (const el of document.querySelectorAll(".prompt .suggestion-item")) {
					const pre = el.querySelector(".suggestion-prefix")?.innerText.trim();
					const all = el.querySelector(".suggestion-title")?.innerText.trim() ?? el.innerText.trim();
					const name = pre ? \`\${pre}: \${all.slice(pre.length).trim()}\` : all;
					if (name !== ${JSON.stringify(query)}) continue;
					return true;
				}
				return null;
			})()`);
			if (p) {
				await clickNode(`Array.from(document.querySelectorAll('.prompt .suggestion-item')).find(el=>{const pre=el.querySelector('.suggestion-prefix')?.innerText.trim();const all=el.querySelector('.suggestion-title')?.innerText.trim()??el.innerText.trim();return (pre?pre+': '+all.slice(pre.length).trim():all)===${JSON.stringify(query)}})`);
				return;
			}
			if (Date.now() > deadline) throw new Error(`no palette command ${JSON.stringify(query)}`);
			await sleep(100);
		}
	}
	/**
	 * Closes every note as a person does: each tab focused (setup), then Mod+W. Not leaf.detach() or the palette's
	 * "Close current tab": Obsidian 1.14.5 (no plugins, no theme) then keeps the closed note's explorer row active, and
	 * a click on that row opens nothing until another file is opened.
	 */
	async function closeNotes() {
		for (let i = 0; i < 20; i++) {
			const left = await ev(`(() => { const l = app.workspace.getLeavesOfType("markdown")[0]; if (!l) return false; app.workspace.setActiveLeaf(l, { focus: true }); l.view.editor?.focus(); return true; })()`);
			if (!left) return;
			await press("w", MOD);
			await sleep(300);
		}
		throw new Error("notes still open after 20 Mod+W");
	}
	/** Clicks a file in the file explorer by its path (opens in the active leaf, like a plain click). */
	async function clickFile(path) {
		return click(`.nav-file-title[data-path=${JSON.stringify(path)}], .nav-folder-title[data-path=${JSON.stringify(path)}]`);
	}
	/** The active view's file path, its editor text and the file's text on disk. */
	async function state() {
		return ev(`(async () => {
			const v = app.workspace.activeLeaf?.view;
			const f = v?.file;
			const editor = v?.editor ? v.editor.getValue() : null;
			const disk = f ? await app.vault.adapter.read(f.path) : null;
			return { path: f?.path ?? null, viewType: v?.getViewType?.(), editor, disk, status: document.querySelector(".status-bar")?.innerText ?? "" };
		})()`);
	}
	return { c, ev, find, click, clickNode, press, type, insertText, palette, closeNotes, clickFile, state, MOD, close: () => c.close() };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
