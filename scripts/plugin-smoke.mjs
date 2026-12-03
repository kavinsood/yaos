// Production bundle smoke checks (run by `node esbuild.config.mjs production`).
//   1. zip layout: yaos/main.js + yaos/manifest.json, byte-identical to the build output;
//   2. forbidden content: no WebAssembly;
//   3. the engine is in main.js once (integration-notes D2): one bundle wrapper
//      function, and engine markers (yjs's import guard, two engine-only strings)
//      each occur exactly once;
//   4. main.js loads as an Obsidian CJS plugin (Obsidian's own loader shape:
//      window.eval of `(function anonymous(require,module,exports){...})`)
//      against a stub "obsidian" (real @codemirror/* from node_modules: they are
//      external), the default export extends Plugin, and onload() against an
//      in-memory vault (src/sim/fakeObsidian.ts) with a paired identity
//      registers the editor extension / settings tab / status bar, never logs
//      the device token, and onunload() stops it. Twice:
//      a. no `Worker` (node): the engine never runs. Run phase "failed" with
//         the reason, the "YAOS stopped" notice, no worker, no status snapshot
//         and no IndexedDB database (nothing ran the engine on main);
//      b. worker carrier: a `Worker` (SmokeWorker, a real thread) is available;
//         the host builds the worker from main.js's own source, the worker
//         answers the startup ping and init, the run reaches phase "running",
//         and its script is exactly main.js's bundle wrapper (no second engine
//         copy anywhere).
import esbuild from "esbuild";
import { strFromU8, unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import * as nativeFiles from "node:fs/promises";
import { createRequire } from "node:module";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { SmokeWorker, eventTarget, obsidianStub, workerScripts } from "./plugin-smoke-env.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const nodeRequire = createRequire(new URL("../package.json", import.meta.url));
const PLUGIN_ID = "yaos";
const TOKEN = "smoke_token_0123456789abcdefghijklmnopqrstuvwxyz";
/** The run's lastError without a Worker (plugin.ts workerCarrier via engineHost.ts start). */
const NO_WORKER_ERROR = "the sync engine could not start: this app cannot run background workers";
/** Strings that exist once per copy of the engine: yjs's import guard, the IDB adapter, the protocol engine. */
const ENGINE_MARKERS = ["__ $YJS$ __", "createIdbStoragePort: IndexedDB is not available", "already initialized"];

function fail(msg) {
	throw new Error(`plugin smoke: ${msg}`);
}

function occurrences(text, needle) {
	let n = 0;
	for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) n++;
	return n;
}

async function loadFakeVault() {
	const r = await esbuild.build({ absWorkingDir: ROOT, entryPoints: ["src/sim/fakeObsidian.ts"], bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "warning" });
	const out = r.outputFiles[0];
	if (!out) fail("fakeObsidian bundle empty");
	return import(`data:text/javascript;base64,${Buffer.from(out.text).toString("base64")}`);
}

async function waitUntil(pred, ms, what) {
	const end = Date.now() + ms;
	while (!pred()) {
		if (Date.now() > end) fail(`timeout waiting for ${typeof what === "function" ? what() : what}`);
		await new Promise((r) => setTimeout(r, 10));
	}
}

/** Bundle wrapper (esbuild.config.mjs) as `Function.prototype.toString` returns it: `function NAME(` ... last `}` before the call. */
function wrapperSource(mainJs, name) {
	const start = mainJs.indexOf(`function ${name}(`);
	const end = mainJs.lastIndexOf("})(require, module, exports);");
	if (start < 0 || end < 0 || occurrences(mainJs, `function ${name}(`) !== 1) fail(`bundle wrapper ${name} not found exactly once`);
	return mainJs.slice(start, end + 1);
}

function checkEngineOnce(mainJs) {
	for (const m of ENGINE_MARKERS) {
		const n = occurrences(mainJs, m);
		if (n !== 1) fail(`engine marker ${JSON.stringify(m)} occurs ${n} times (expected 1: the engine must be in main.js once)`);
	}
}

/** carrier "worker": SmokeWorker is the global Worker; "none": no Worker at all (the engine must not start). */
async function smokePlugin(mainJs, manifest, carrier) {
	const saved = {
		notices: [],
		// A paired install (identity-per-store §3): data.json holds the pairing grant; the store mints its own device.
		data: { identity: { host: "https://relay.example", vaultId: "smokeVaultAAAAAAAAAAAA", grantId: "smoke-grant-000000001", grantSecret: TOKEN, grantName: "smoke", vaultGeneration: null } },
	};
	const stub = obsidianStub(saved, fail);
	const requested = [];
	const fakeRequire = (id) => {
		requested.push(id);
		if (id === "obsidian") return stub;
		if (id === "@codemirror/state" || id === "@codemirror/view") return nodeRequire(id);
		throw new Error(`unexpected require(${JSON.stringify(id)})`);
	};
	const mod = { exports: {} };
	// Obsidian's loader (app.js loadPlugin): window.eval("(function anonymous(require,module,exports){" + code + "\n})\n//# sourceURL=plugin:<id>\n").
	const load = (0, eval)(`(function anonymous(require,module,exports){${mainJs}\n})\n//# sourceURL=plugin:${PLUGIN_ID}\n`);
	load(fakeRequire, mod, mod.exports);
	const Ctor = mod.exports.default;
	if (typeof Ctor !== "function") fail(`module.exports.default is ${typeof Ctor}`);
	const extra = requested.filter((id) => !["obsidian", "@codemirror/state", "@codemirror/view"].includes(id));
	if (extra.length) fail(`unexpected requires ${extra.join(",")}`);

	const { FakeObsidianVault } = await loadFakeVault();
	const vault = new FakeObsidianVault(false);
	// Recorded desktop shape (1.14.5/1.15.0): an instance-owned fsPromises and getBasePath.
	// Smoke checks hook installation/disposal only; this fake vault never calls native writes.
	// The actual pre-overwrite guarantee is exercised by the filesystem and real-app regressions.
	vault.adapter.fsPromises = nativeFiles;
	vault.adapter.getBasePath = () => "/yaos-bundle-smoke-no-native-writes";
	// Recorded Linux adapter shape; the native folder-event guarantee has real-app coverage.
	vault.adapter.files = { '/': { type: 'folder' } };
	vault.adapter.watchers = { '/': {} };
	vault.adapter.startWatchPath = async (path) => { vault.adapter.watchers[path] = {}; };
	vault.adapter.stopWatchPath = (path) => { delete vault.adapter.watchers[path]; };
	const nativeRename = vault.adapter.rename;
	vault.put("hello.md", "hello from the smoke vault");
	const workspace = { getLeavesOfType: () => [], on: () => ({}), offref() {}, onLayoutReady: (cb) => cb() };
	// App.loadLocalStorage / saveLocalStorage: the vault registration's storage (the install record).
	const local = new Map();
	const app = { vault, workspace, loadLocalStorage: (k) => local.get(k) ?? null, saveLocalStorage: (k, v) => void local.set(k, v) };
	const g = globalThis;
	const prev = { document: g.document, window: g.window, indexedDB: g.indexedDB, IDBKeyRange: g.IDBKeyRange, Worker: g.Worker };
	// Obsidian always has IndexedDB; node does not (the engine's store is real IndexedDB code).
	g.indexedDB = new IDBFactory();
	g.IDBKeyRange = IDBKeyRange;
	if (carrier === "worker") {
		SmokeWorker.base = `${ROOT}package.json`;
		g.Worker = SmokeWorker;
	} else if (typeof g.Worker !== "undefined") fail("node has a global Worker; the no-Worker smoke needs none");
	const logged = [];
	const origDebug = console.debug;
	g.document = eventTarget({ visibilityState: "visible", hidden: false });
	const nativeCloseListeners = new Set();
	const nativeWindow = {
		webContents: { session: { flushStorageData() {} } },
		on: (_name, listener) => nativeCloseListeners.add(listener),
		removeListener: (_name, listener) => nativeCloseListeners.delete(listener),
	};
	g.window = eventTarget({ setTimeout, clearTimeout, setInterval, clearInterval, electron: { remote: { getCurrentWindow: () => nativeWindow } } });
	console.debug = (...a) => logged.push(a.join(" "));
	const scriptsBefore = workerScripts.length;
	try {
		const plugin = new Ctor(app, { ...manifest, dir: `.obsidian/plugins/${PLUGIN_ID}` });
		if (!(plugin instanceof stub.Plugin)) fail("default export does not extend Plugin");
		await plugin.onload();
		if (plugin.editorExtensions.length !== 1) fail("collab editor extension not registered");
		if (plugin.settingTabs.length !== 1) fail("settings tab not registered");
		if (plugin.statusBarItems.length !== 1) fail("status bar item not added");
		if (plugin.commands.length === 0) fail("no commands registered");
		const ctl = plugin.controller;
		if (!ctl) fail("controller missing after onload");
		const state = () => `${JSON.stringify(ctl.runState())}; log: ${logged.slice(-8).join(" | ").replaceAll(TOKEN, "<token>")}`;
		await waitUntil(() => ctl.runState().phase === "running" || ctl.runState().phase === "failed", 10_000, () => `engine running on ${carrier} (${state()})`);
		const rs = ctl.runState();
		if (carrier === "worker") {
			if (rs.phase !== "running") fail(`${carrier}: run state ${state()}`);
			await waitUntil(() => ctl.status() !== null, 3000, "status snapshot");
			if (ctl.status().transport !== carrier) fail(`${carrier}: status transport ${ctl.status().transport}`);
		} else {
			if (rs.phase !== "failed" || !rs.lastError?.includes(NO_WORKER_ERROR)) fail(`no Worker: run state ${state()} (expected failed: ${NO_WORKER_ERROR})`);
			if (!saved.notices.some((n) => n.startsWith("YAOS stopped: ") && n.includes(NO_WORKER_ERROR))) fail(`no Worker: no "YAOS stopped" notice (${JSON.stringify(saved.notices)})`);
			if (ctl.status() !== null) fail("no Worker: an engine reported status");
			const dbs = await g.indexedDB.databases();
			if (dbs.length !== 0) fail(`no Worker: IndexedDB databases opened on main: ${dbs.map((d) => d.name).join(",")}`);
		}
		if (g.document.listeners("visibilitychange") === 0 || g.window.listeners("pagehide") === 0) fail("lifecycle listeners not attached");
		const scripts = workerScripts.slice(scriptsBefore);
		plugin.onunload();
		await plugin.unloaded;
		for (const d of plugin.disposers.reverse()) await d();
		await Promise.resolve();
		if (vault.adapter.fsPromises !== nativeFiles) fail("desktop recovery hook leaked after unload");
		if (vault.adapter.rename !== nativeRename) fail("desktop folder observation hook leaked after unload");
		if (nativeCloseListeners.size) fail("desktop close listener leaked after unload");
		if (ctl.runState().phase !== "stopped") fail(`after unload: ${JSON.stringify(ctl.runState())}`);
		if (logged.join("\n").includes(TOKEN) || saved.notices.join("\n").includes(TOKEN)) fail("grant secret leaked to logs/notices");
		if (vault.trashed.length !== 0 || vault.text("hello.md") !== "hello from the smoke vault") fail("smoke run modified the vault");
		return { commands: plugin.commands.map((c) => c.name), scripts };
	} finally {
		console.debug = origDebug;
		for (const [k, v] of Object.entries(prev)) {
			if (v === undefined) delete g[k];
			else g[k] = v;
		}
		// yjs flags itself on globalThis; the next smoke run loads main.js again in this process (Obsidian: a new window).
		delete g[ENGINE_MARKERS[0]];
	}
}

export async function smokeCheck({ mainJs, zipPath, manifest, bundleFunctionName }) {
	const entries = unzipSync(readFileSync(zipPath));
	const names = Object.keys(entries).filter((n) => !n.endsWith("/")).sort();
	if (JSON.stringify(names) !== JSON.stringify([`${PLUGIN_ID}/main.js`, `${PLUGIN_ID}/manifest.json`])) fail(`zip entries ${JSON.stringify(names)}`);
	if (strFromU8(entries[`${PLUGIN_ID}/main.js`]) !== mainJs) fail("zip main.js differs");
	if (JSON.parse(strFromU8(entries[`${PLUGIN_ID}/manifest.json`])).id !== PLUGIN_ID) fail("zip manifest id");
	if (mainJs.includes("WebAssembly")) fail("bundle mentions WebAssembly");
	checkEngineOnce(mainJs);
	const wrapper = wrapperSource(mainJs, bundleFunctionName);

	const none = await smokePlugin(mainJs, manifest, "none");
	if (none.scripts.length !== 0) fail("no-Worker smoke started a worker");
	for (const name of ["Run device check", "Run large attachment check (max size)"]) if (!none.commands.includes(name)) fail(`command "${name}" not registered`);
	const worker = await smokePlugin(mainJs, manifest, "worker");
	if (worker.scripts.length !== 1) fail(`worker smoke started ${worker.scripts.length} workers (expected 1)`);
	const script = worker.scripts[0];
	if (!script.startsWith(`(${wrapper})(`)) fail("worker script is not main.js's bundle wrapper");
	if (occurrences(script, ENGINE_MARKERS[0]) !== 1) fail("worker script carries more than one engine");
	console.log(
		`plugin smoke: OK  zip layout, no WASM, engine once (${ENGINE_MARKERS.length} markers x1), ` +
			`no Worker: onload -> failed ("YAOS stopped", no engine on main) -> unload (${none.commands.length} commands), onload -> running/worker (script = main.js wrapper, ${(script.length / 1024).toFixed(1)} KiB) -> unload`,
	);
	console.log(`plugin smoke: commands: ${none.commands.join(" | ")}`);
}
