import {createHash} from "node:crypto";
import {createJournal} from "./journal.mjs";
import {captureAppInputs,captureDeviceInputs,captureInitialFixture,loadJournalReplay,normalizeExtraPlugins,verifyReplayDeviceInputs,verifyReplayFixtureInputs,verifyReplayHarnessInputs} from "./replay-inputs.mjs";
import {withCdpContext} from "./cdp.mjs";
import {prepareNetworkRecording} from "./recording-session.mjs";
import {validateRecording} from "./check-recording.mjs";
import {snapshotHarness} from "./source-snapshot.mjs";
import {activeElapsedMs} from './linux-awake.mjs';
import {observeNativeSaveReads} from './native-delete.mjs';
import {RAPID_QUIT_FOCUS,validateRapidQuitInput,installRapidQuitFocusFixture,verifyRapidQuitFocusFixture,writeRapidQuitTimings} from './rapid-quit-window.mjs';
// Experiment: a seeded session of file operations and lifecycle events on two or three paired bench devices (real Obsidian, folder
// notes and the owner's other plugins), checked by a node-fs oracle after every action and after every settle
// (fileops.mjs). Each failure saves the action list, both devices' tracer traces, screenshots and disk diffs.
//
//   node e2e/obsidian/exp-fileops.mjs --label fo --build <plugin dir> --relay <url> [--seed 1] [--steps 25]
//        [--profile mixed|rename|move|tabs|edit|dirty|disrupt|net|external] [--vault-seed 1] [--port 9401]
//        [--out <dir>] [--no-trace] [--replay <actions.json>] [--reuse] [--asar 1.14.5] [--devices 2|3]
//   Fresh by default: both devices are made anew (vault generated from --vault-seed, a new YAOS vault on the relay, the
//   second device paired). --reuse: the devices <label>-a and <label>-b are up and settled on that vault (replay).
//   --profile: the mix of actions (PROFILES). --steps: groups of actions (each group ends with a settle).
//   Exit status 1 on any violation or harness error.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { connect as tcp } from "node:net";
import { join } from "node:path";
import { createVault, down, pair, up } from "./bench.mjs";
import { writeVault } from "./gen-vault.mjs";
import { diffNotes, readNotes } from "./restore.mjs";
import {freezeDevices} from "./freeze.mjs";
import { checkTrace } from "./trace-check.mjs";
import { Dev, World, dirOf, isFolderNote, rngOf, rowOf, saveEvidence, settle, sleep, transientCheck } from "./fileops.mjs";
import { HarnessError, OPS } from "./fileops-actions.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes(n);
const LABEL = arg("--label", "fo");
const SEED = Number(arg("--seed", 1));
const STEPS = Number(arg("--steps", 25));
const PROFILE = arg("--profile", "mixed");
const VSEED = Number(arg("--vault-seed", 1));
const PORT = Number(arg("--port", 9401));
const DEVICE_COUNT = Number(arg("--devices", 2));
if (![2, 3].includes(DEVICE_COUNT)) throw new Error("--devices must be 2 or 3");
const DEVICE_KEYS = ["a", "b", "c"].slice(0, DEVICE_COUNT);
const ASAR = arg("--asar", "1.14.5");
if (flag("--plugin-native-burst") && ASAR !== "1.15.0") throw new Error("--plugin-native-burst requires Obsidian 1.15.0");
const OUT = arg("--out", join(homedir(), "yaos-bench", "results", `${LABEL}-${PROFILE}-s${SEED}`));
const TRACE = !flag("--no-trace");
let REPLAY = arg("--replay", null) ? JSON.parse(readFileSync(arg("--replay"), "utf8")) : null;
const REPLAY_JOURNAL = arg("--replay-journal", null);
const RAPID_QUIT_FOCUS_MODE = flag("--rapid-quit-focus-hotkey");
let replayCapture = null;
const ROOT = join(homedir(), "yaos-bench");
let sessionVaultName = null;
let journal = null, networkRecording = null, journalFinished = false;
// Synchronous terminal evidence only: this hook sends no app/network input.
process.once("exit", (code) => {
 if (!journal) return;
 try { if (!journalFinished) journal.append("session.exit", { code, completed: false }); journal.close(); }
 catch { process.exitCode = 1; console.error("action journal finalization failed"); }
});
const fileHash = path => path && existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null;

// Action mixes (weights). Every profile can plan every action; the disruptions need a profile that asks for them.
const PROFILES = {
	mixed: { open: 10, type: 14, rename: 8, move: 6, create: 3, mkdir: 1, delete: 3, newtab: 2, closetab: 2, nexttab: 2, split: 2, back: 2, forward: 1, togglemode: 2, undo: 2, paste: 2, replace: 2 },
	rename: { open: 8, type: 8, rename: 22, renameOpen: 12, renameDirty: 10, create: 3, closetab: 2, split: 3 },
	move: { open: 8, type: 6, move: 22, moveOpen: 8, mkdir: 4, create: 6, delete: 5, rename: 4 },
	tabs: { open: 14, type: 10, newtab: 6, closetab: 6, nexttab: 8, split: 8, back: 6, forward: 4, togglemode: 6, undo: 3, switcher: 8 },
	edit: { open: 8, type: 18, undo: 6, paste: 8, replace: 8, split: 3, togglemode: 2 },
	dirty: { open: 6, typeSwitch: 14, typeClose: 6, renameDirty: 8, typeDelete: 3, typeMove: 4 },
	disrupt: { open: 6, type: 10, reload: 5, reloadDirty: 6, restart: 3, restartDirty: 3, kill9: 4, plugin: 2 },
	net: { open: 6, type: 8, netCycle: 10, netRename: 6, netDelete: 3, netMove: 3 },
	external: { open: 8, type: 6, extAppend: 8, extPrepend: 8, extPrependDirty: 8, extOverwrite: 6, extDelete: 3, extRename: 3, extCreate: 3 },
	// An external edit at the same spot as the editor's typing (both at the end): the contract's overlapping case, a conflict copy.
	extoverlap: { open: 6, extAppendDirty: 10, extOverwriteDirty: 4 },
};
// One seeded generator mixes every action family for the release soak. Existing profile seeds remain unchanged.
PROFILES.soak = { ...PROFILES.mixed, ...PROFILES.rename, ...PROFILES.move, ...PROFILES.tabs,
	...PROFILES.edit, ...PROFILES.dirty, ...PROFILES.disrupt, ...PROFILES.net, ...PROFILES.external,
	...PROFILES.extoverlap, netSame: 6, workerRecovery: 3, workerQuit: 3, engineRestart: 2 };
if (!PROFILES[PROFILE]) throw new Error(`unknown profile ${PROFILE}`);
const WORDS = "harbor ember quill lantern meadow orbit pepper tundra willow zephyr copper marble".split(" ");

const log = (s) => { console.log(s); mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, "log.txt"), `${new Date().toISOString()} ${s}\n`, { flag: "a" }); };

async function ensureProxy(port) {
	const alive = await new Promise((res) => { const s = tcp(port, "127.0.0.1", () => { s.destroy(); res(true); }); s.on("error", () => res(false)); });
	if (alive) return;
	mkdirSync(join(ROOT, "run"), { recursive: true });
	const c = spawn(process.execPath, [new URL("./netproxy.mjs", import.meta.url).pathname, String(port), join(ROOT, "run", `block-${port}`)], { detached: true, stdio: "ignore" });
	c.unref();
	await sleep(500);
}

async function setupFresh(buildDir, relay) {
	const origDir = join(homedir(), "yaos-bench", "originals", `fo-g${VSEED}`);
	const obDir = `${origDir}-ob`;
	await writeVault(origDir, VSEED, { extraPlugins: normalizeExtraPlugins(arg("--extra-plugins", "")) });
	const appj = join(origDir, ".obsidian", "app.json");
	writeFileSync(appj, JSON.stringify({ ...JSON.parse(readFileSync(appj, "utf8")), trashOption: "local" }, null, 2));
	if (RAPID_QUIT_FOCUS_MODE) installRapidQuitFocusFixture(origDir);
	rmSync(obDir, { recursive: true, force: true });
	mkdirSync(obDir, { recursive: true });
	cpSync(join(origDir, ".obsidian"), join(obDir, ".obsidian"), { recursive: true });
 const fixtureInputs=Object.fromEntries(DEVICE_KEYS.map(key=>[key,captureInitialFixture(key==="a"?origDir:obDir)]));
 journal.append("setup.fixture.inputs",{schema:1,source:"generated-before-first-up",devices:fixtureInputs});
 if(replayCapture){
  journal.append("replay.fixture-preflight",verifyReplayFixtureInputs(replayCapture,fixtureInputs));
  const expected=captureDeviceInputs(origDir,{productBuild:buildDir});
  for(const key of DEVICE_KEYS)journal.append("replay.device-preflight",verifyReplayDeviceInputs(replayCapture,key,expected,{variant:flag("--replay-variant")}));
 }
	const passwordStore = arg("--password-store", "basic");
	for (const key of DEVICE_KEYS.slice(1)) await down(`${LABEL}-${key}`).catch(() => {});
	for (let i = 0; i < DEVICE_COUNT; i++) await ensureProxy(PORT + 9 + i * 10);
	await networkRecording.ready();
	const A = `${LABEL}-a`;
	await up(A, { port: PORT, from: origDir, build: buildDir, proxy: PORT + 9, asar: ASAR, passwordStore });
	sessionVaultName = `${LABEL}-${Date.now().toString(36)}`;
	await createVault(A, { relay, vaultName: sessionVaultName });
	for (let i = 1; i < DEVICE_COUNT; i++) {
		const name = `${LABEL}-${DEVICE_KEYS[i]}`;
		await up(name, { port: PORT + i, from: obDir, build: buildDir, proxy: PORT + 9 + i * 10, asar: ASAR, passwordStore });
		await pair(A, name);
	}
	return origDir;
}

// ---------------------------------------------------------------- the planner

function planner(w) {
	const r = w.rng;
	const pick = (xs) => xs[Math.floor(r() * xs.length)];
	const peer = (d) => { const others = DEVICE_KEYS.filter((k) => k !== d); return others.length === 1 ? others[0] : pick(others); };
	const name = (p) => `${p}${w.n++} ${pick(WORDS)}`;
	const token = () => ` zq${w.n++}x${Math.floor(r() * 1e6)}`;
	const notes = () => [...w.model.keys()].filter((p) => !isFolderNote(p) && !/conflict/i.test(p));
	const clean = (p) => { const e = w.model.get(p); return e && !e.par.size && !e.may.length; };
	const hub = () => [...w.model].sort((x, y) => y[1].text.length - x[1].text.length)[0][0];
	const openOn = (st, d, path) => st[d].some((l) => l.path === path);
	const recentPath = (st, d) => { const l = st[d].find((x) => x.recent && x.type === "markdown" && x.path && w.model.has(x.path) && x.mode !== "preview"); return l?.path ?? null; };
	const openAct = (d, path, via = "explorer") => ({ dev: d, op: "open", path, via });
	/** actions that make `path` the most recent leaf of d (an open, unless it already is) */
	const ensure = (st, d, path, via) => (recentPath(st, d) === path ? [] : [openAct(d, path, via ?? (r() < 0.25 ? "switcher" : "explorer"))]);

	/** Folders the acting device has (an empty folder made on the other device does not sync). */
	let actor = null;
	const dirs = () => [...w.dirs].filter((x) => actor === null || existsSync(join(w.devs[actor].vault, x)));
	const gen = {
		open: (st, d) => { const p = r() < 0.2 ? hub() : r() < 0.2 ? pick([...w.model.keys()].filter(isFolderNote).concat(notes())) : pick(notes()); return [openAct(d, p, r() < 0.3 ? "switcher" : "explorer")]; },
		switcher: (st, d) => [openAct(d, pick(notes()), "switcher")],
		type: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "type", path: p, text: token() }]; },
		typeSwitch: (st, d) => { const p = recentPath(st, d) ?? pick(notes().filter(clean)); const to = pick(notes().filter((x) => x !== p)); return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token() }, { dev: d, op: "open", path: to, via: "explorer", gap: Math.floor(r() * 1800) }]; },
		typeClose: (st, d) => { const p = recentPath(st, d) ?? pick(notes().filter(clean)); return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token() }, { dev: d, op: "closetab", gap: Math.floor(r() * 1800) }]; },
		renameDirty: (st, d) => { const p = recentPath(st, d) ?? pick(notes().filter((x) => clean(x))); if (!clean(p) || isFolderNote(p)) return null; return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token() }, { dev: d, op: "rename", path: p, newName: name("rd"), via: pick(["explorer", "title", "palette"]), gap: Math.floor(r() * 1500) }]; },
		typeDelete: (st, d) => { const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token() }, { dev: d, op: "delete", path: p, via: "palette", gap: Math.floor(r() * 1500) }]; },
		typeMove: (st, d) => { const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); const to = pick(dirs().filter((x) => x !== dirOf(p))); if (!to) return null; return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token() }, { dev: d, op: "move", path: p, to, via: "drag", gap: Math.floor(r() * 1500) }]; },
		rename: (st, d) => {
			if (r() < 0.12) { const f = pick(dirs()); if (!f) return null; return [{ dev: d, op: "rename", path: f, newName: name("fr"), via: "explorer" }]; }
			const p = pick(notes()); if (!clean(p)) return null;
			const via = pick(["explorer", "title", "palette"]);
			return via === "explorer" ? [{ dev: d, op: "rename", path: p, newName: name("rn"), via }] : [...ensure(st, d, p), { dev: d, op: "rename", path: p, newName: name("rn"), via }];
		},
		renameOpen: (st, d) => { const o = peer(d); const p = recentPath(st, o) ?? recentPath(st, d); if (!p || isFolderNote(p) || !clean(p)) return null; const via = pick(["explorer", "title", "palette"]); return [...(via === "explorer" ? [] : ensure(st, d, p)), { dev: d, op: "rename", path: p, newName: name("ro"), via }]; },
		move: (st, d) => {
			const isF = r() < 0.2;
			const src = isF ? pick(dirs().filter((x) => [...w.model.keys()].some((k) => k.startsWith(`${x}/`)))) : pick(notes());
			if (!src || (!isF && !clean(src))) return null;
			const dests = dirs().filter((x) => x !== dirOf(src) && x !== src && !x.startsWith(`${src}/`) && !w.model.has(`${x}/${src.split("/").pop()}`) && !w.dirs.has(`${x}/${src.split("/").pop()}`) && !(!isF && src.endsWith(`/${x.split("/").pop()}.md`)));
			const toRoot = dirOf(src) && !w.model.has(src.split("/").pop()) && !w.dirs.has(src.split("/").pop()) && r() < 0.3;
			const to = toRoot ? "" : pick(dests);
			if (to === undefined) return null;
			const via = to === "" ? pick(["menu", "palette"]) : pick(["drag", "drag", "menu", "palette"]);
			return [...(via === "palette" && !isF ? ensure(st, d, src) : []), { dev: d, op: "move", path: src, to, via: via === "palette" && isF ? "menu" : via }];
		},
		moveOpen: (st, d) => { const o = peer(d); const p = recentPath(st, o); if (!p || isFolderNote(p) || !clean(p)) return null; const to = pick(dirs().filter((x) => x !== dirOf(p) && !w.model.has(`${x}/${p.split("/").pop()}`) && !p.endsWith(`/${x.split("/").pop()}.md`))); if (to === undefined) return null; return [{ dev: d, op: "move", path: p, to, via: "drag" }]; },
		create: (st, d) => { const dir = r() < 0.4 ? "" : pick(dirs()); const n = name("nn"); return [{ dev: d, op: "create", dir, name: n, via: dir ? "menu" : "palette" }, { dev: d, op: "type", path: dir ? `${dir}/${n}.md` : `${n}.md`, text: `body of ${n}\n${token()}` }]; },
		mkdir: (st, d) => { const parent = r() < 0.5 ? "" : pick(dirs()); return [{ dev: d, op: "mkdir", parent, name: name("nd") }]; },
		delete: (st, d) => { if (notes().length < 25) return null; if (r() < 0.15) { const f = pick(dirs().filter((x) => [...w.model.keys()].every((k) => !k.startsWith(`${x}/`) || clean(k)))); if (!f || f.split("/").length > 1) return null; return [{ dev: d, op: "delete", path: f, via: "menu" }]; } const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return r() < 0.5 ? [{ dev: d, op: "delete", path: p, via: "menu" }] : [...ensure(st, d, p), { dev: d, op: "delete", path: p, via: "palette" }]; },
		newtab: (st, d) => [{ dev: d, op: "newtab" }],
		closetab: (st, d) => [{ dev: d, op: "closetab" }],
		nexttab: (st, d) => [{ dev: d, op: "nexttab" }],
		split: (st, d) => (recentPath(st, d) ? [{ dev: d, op: "split" }] : null),
		back: (st, d) => [{ dev: d, op: "back" }],
		forward: (st, d) => [{ dev: d, op: "forward" }],
		togglemode: (st, d) => (st[d].some((l) => l.recent && l.type === "markdown" && l.path) ? [{ dev: d, op: "togglemode" }] : null),
		undo: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "undo", path: p, redo: r() < 0.3 }]; },
		paste: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; const big = w.model.get(p).text.length > 100_000; return [{ dev: d, op: "paste", path: p, seed: w.n++, size: pick(big ? [3000, 20000] : [3000, 60000, 200000]) }]; },
		replace: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "replace", path: p, seed: w.n++, size: pick([500, 8000, 90000]), clear: r() < 0.15 }]; },
		reload: (st, d) => [{ dev: d, op: "reload" }],
		reloadDirty: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "reload", typed: { path: p, text: token() } }]; },
		restart: (st, d) => [{ dev: d, op: "restart", how: "quit" }],
		restartDirty: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "restart", how: "quit", typed: { path: p, text: token() } }]; },
		kill9: (st, d) => { const p = recentPath(st, d); return [{ dev: d, op: "restart", how: "kill9", ...(p && clean(p) ? { typed: { path: p, text: token() } } : {}) }]; },
		plugin: (st, d) => [{ dev: d, op: "plugin" }],
		engineRestart: () => [{ dev: actor, op: "engineRestart" }],
		workerRecovery: (st, d) => {
			const p = recentPath(st, d) ?? pick(notes().filter(clean)); if (!p || !clean(p)) return null;
			return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token(), delay: 0, gap: pick([20, 250]) },
				{ dev: d, op: "workerCrash", typed: { path: p, text: token() }, after: { path: p, text: token() } }];
		},
		workerQuit: (st, d) => {
			const p = recentPath(st, d) ?? pick(notes().filter(clean)); if (!p || !clean(p)) return null;
			return [...ensure(st, d, p), { dev: d, op: "type", path: p, text: token(), delay: 0, gap: pick([20, 250]) },
				{ dev: d, op: "workerCrash", typed: { path: p, text: token() }, after: { path: p, text: token() }, recover: false },
				{ dev: d, op: "restart", how: "quit" }];
		},
		netSame: (st, d) => {
			const o = peer(d), p = pick(notes().filter(clean)); if (!p) return null;
			return [...ensure(st, d, p), ...ensure(st, o, p), { dev: d, op: "net", up: false },
				{ dev: d, op: "type", path: p, text: token(), how: "par" },
				{ dev: o, op: "type", path: p, text: token(), how: "par" }, { dev: d, op: "net", up: true }];
		},
		// network loss on one device while both edit, then back
		netCycle: (st, d) => { const o = peer(d); const cand = notes().filter(clean); const p = pick(cand); const q = pick(cand.filter((x) => x !== p)); return [[{ dev: d, op: "net", up: false }], ...[...ensure(st, d, p), { dev: d, op: "type", path: p, text: token() }].map((x) => [x]), ...[...ensure(st, o, q), { dev: o, op: "type", path: q, text: token() }].map((x) => [x]), [{ dev: d, op: "net", up: true }]]; },
		netRename: (st, d) => { const o = peer(d); const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return [[{ dev: d, op: "net", up: false }], ...ensure(st, d, p).map((x) => [x]), [{ dev: d, op: "type", path: p, text: token(), how: "must" }], [{ dev: o, op: "rename", path: p, newName: name("nr"), via: "explorer" }], [{ dev: d, op: "net", up: true }]]; },
		netDelete: (st, d) => { if (notes().length < 25) return null; const o = peer(d); const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return [[{ dev: d, op: "net", up: false }], ...ensure(st, d, p).map((x) => [x]), [{ dev: d, op: "type", path: p, text: token() }], [{ dev: o, op: "delete", path: p, via: "menu", expectRestore: true }], [{ dev: d, op: "net", up: true }]]; },
		netMove: (st, d) => { const o = peer(d); const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); const to = pick(dirs().filter((x) => x !== dirOf(p) && !w.model.has(`${x}/${p.split("/").pop()}`) && !p.endsWith(`/${x.split("/").pop()}.md`))); if (to === undefined) return null; return [[{ dev: d, op: "net", up: false }], ...ensure(st, d, p).map((x) => [x]), [{ dev: d, op: "type", path: p, text: token() }], [{ dev: o, op: "move", path: p, to, via: "drag" }], [{ dev: d, op: "net", up: true }]]; },
		extAppend: (st, d) => { const p = pick(notes().filter(clean)); return [{ dev: d, op: "external", kind: "append", path: p, text: token() }]; },
		extAppendDirty: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "type", path: p, text: token(), delay: 0, gap: 50 }, { dev: d, op: "external", kind: "append", path: p, text: token(), expectOverlap: true }]; },
		extPrepend: (st, d) => { const p = pick(notes().filter(clean)); return [{ dev: d, op: "external", kind: "prepend", path: p, text: `ext line ${w.n++}` }]; },
		extPrependDirty: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p)) return null; return [{ dev: d, op: "type", path: p, text: token() }, { dev: d, op: "external", kind: "prepend", path: p, text: `ext line ${w.n++}` }]; },
		extOverwrite: (st, d) => { const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return [{ dev: d, op: "external", kind: "overwrite", path: p, seed: w.n++, size: pick([400, 6000, 80000]) }]; },
		extOverwriteDirty: (st, d) => { const p = recentPath(st, d); if (!p || !clean(p) || isFolderNote(p)) return null; return [{ dev: d, op: "type", path: p, text: token(), delay: 0, gap: 50 }, { dev: d, op: "external", kind: "overwrite", path: p, seed: w.n++, size: pick([400, 6000]), expectOverlap: true }]; },
		extDelete: (st, d) => { if (notes().length < 25) return null; const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return [{ dev: d, op: "external", kind: "delete", path: p }]; },
		extRename: (st, d) => { const p = pick(notes().filter((x) => clean(x) && !isFolderNote(x))); return [{ dev: d, op: "external", kind: "rename", path: p, newName: name("xr") }]; },
		extCreate: (st, d) => { const dir = r() < 0.5 ? "" : pick(dirs()); return [{ dev: d, op: "external", kind: "create", path: dir ? `${dir}/${name("xc")}.md` : `${name("xc")}.md`, seed: w.n++, size: pick([300, 5000]) }]; },
	};
	return async function next(profile) {
		const st = Object.fromEntries(await Promise.all(Object.entries(w.devs).map(async ([k, dev]) => [k, await dev.leaves()])));
		const weights = Object.entries(PROFILES[profile]);
		for (let tries = 0; tries < 30; tries++) {
			let x = r() * weights.reduce((s, [, v]) => s + v, 0);
			const op = weights.find(([, v]) => (x -= v) < 0)[0];
			const d = pick(DEVICE_KEYS);
			actor = d;
			const g = gen[op](st, d);
			if (!g) continue;
			// A group: steps of concurrent actions. A flat list means one action per step.
			return { op, steps: g.map((s) => (Array.isArray(s) ? s : [s])) };
		}
		throw new HarnessError(`no ${profile} action is possible`);
	};
}

import {validateWatcherBurstInput} from './watcher-native-burst.mjs';
import {validatePluginBurstInput} from './plugin-native-prefix.mjs';

// ---------------------------------------------------------------- the run

async function runAction(w, a) {
	const d = w.devs[a.dev];
	const leaves = await d.leaves().catch(() => []);
	const other = (await Promise.all(Object.entries(w.devs).filter(([k]) => k !== a.dev).map(([, peer]) => peer.leaves().catch(() => [])))).flat();
	const target = a.path;
	const ctx = [leaves.some((l) => l.dirty) ? "dirty-self" : null, target && leaves.some((l) => l.path === target) ? "open-self" : null, target && other.some((l) => l.path === target) ? "open-peer" : null, target && other.some((l) => l.dirty && l.path === target) ? "dirty-peer" : null].filter(Boolean);
	w.cover(`${a.op}${a.via ? `.${a.via}` : ""}`);
	for (const c of ctx) w.cover(`${a.op}${a.via ? `.${a.via}` : ""}@${c}`);
	w.actions.push({ ...a, ctx });
	log(`  ${a.dev} ${a.op} ${JSON.stringify({ ...a, dev: undefined, op: undefined, text: a.text?.length > 40 ? undefined : a.text })} [${ctx.join(",")}]`);
	await OPS[a.op](w, d, a);
}

async function main() {
 if(flag("--watcher-native-burst")&&ASAR!=="1.15.0")throw new Error("native watcher burst is scoped to the 1.15.0 folder watcher regression");
 const app=process.env.OBSIDIAN_APP??(process.platform==="darwin"?"/Applications/Obsidian.app/Contents/MacOS/Obsidian":"/opt/obsidian/obsidian");
 const appInputs=captureAppInputs({app,version:ASAR});
 const current={seed:SEED,vaultSeed:VSEED,version:ASAR,devices:DEVICE_KEYS,profile:PROFILE,
  extraPlugins:normalizeExtraPlugins(arg("--extra-plugins","")),passwordStore:arg("--password-store","basic"),
  watcherNativeBurst:flag("--watcher-native-burst"),pluginNativeBurst:flag("--plugin-native-burst"),rapidQuitFocusHotkey:RAPID_QUIT_FOCUS_MODE?RAPID_QUIT_FOCUS:false,
  node:process.version,platform:process.platform,arch:process.arch,appInputs,relay:arg("--relay")??null,networkPlanSha256:fileHash(arg("--network-plan")),networkReplayMode:!!arg("--network-replay"),networkReplaySource:arg("--network-replay")??null,
  buildSha256:fileHash(arg("--build")?join(arg("--build"),"main.js"):null),manifestSha256:fileHash(arg("--build")?join(arg("--build"),"manifest.json"):null)};
 if(REPLAY_JOURNAL){
  if(REPLAY||flag("--reuse"))throw new Error("--replay-journal requires a fresh namespace and cannot combine with --replay or --reuse");
  for(const name of ["--seed","--vault-seed","--asar","--devices","--profile","--extra-plugins","--build"])if(!flag(name))throw new Error("strict journal replay requires an explicit "+name);
  replayCapture=loadJournalReplay(REPLAY_JOURNAL,{current,variant:flag("--replay-variant")});REPLAY=replayCapture.replay;
 }else if(flag("--replay-variant"))throw new Error("--replay-variant requires --replay-journal and denotes a new-product proof, not an exact replay");
 validateWatcherBurstInput(REPLAY,flag("--watcher-native-burst"),ASAR);
 validatePluginBurstInput(REPLAY,flag("--plugin-native-burst"),ASAR);
 validateRapidQuitInput(REPLAY,RAPID_QUIT_FOCUS_MODE);
 if(RAPID_QUIT_FOCUS_MODE&&(flag("--reuse")||!TRACE))throw new Error("rapid-quit focus setup requires a fresh traced fixture");
 process.env.YAOS_RECORD_DIR = join(OUT, "recordings");
 journal = createJournal(join(OUT, "action-journal.ndjson"), {
  label: LABEL, seed: SEED, vaultSeed: VSEED, profile: PROFILE, steps: STEPS, replayInputsSchema:1,mainNetworkCaptureRequired:true,
  ...(RAPID_QUIT_FOCUS_MODE?{rapidQuitFocusHotkey:RAPID_QUIT_FOCUS}:{}),
  version: ASAR, devices: DEVICE_KEYS, port: PORT, node: process.version,
  platform: process.platform, arch: process.arch, reuse: flag("--reuse"), watcherNativeBurst:flag("--watcher-native-burst"), pluginNativeBurst:flag("--plugin-native-burst"),
  networkPlan: arg("--network-plan") ?? null, networkPlanSha256: fileHash(arg("--network-plan")), networkReplay: arg("--network-replay") ?? null,networkReplayMode:!!arg("--network-replay"),
  build: arg("--build") ?? null, buildSha256: fileHash(arg("--build") ? join(arg("--build"), "main.js") : null),
  manifestSha256: fileHash(arg("--build") ? join(arg("--build"), "manifest.json") : null),
  app: appInputs.app.path, appSha256: appInputs.app.sha256, appInputs,
  relay: arg("--relay") ?? null, replay: arg("--replay") ?? null, replaySha256: fileHash(arg("--replay")),
  extraPlugins: normalizeExtraPlugins(arg("--extra-plugins", "")).join(","), replayMode:replayCapture?.proof.mode??(REPLAY?"action-input-only":"seeded-planner"), replaySource:replayCapture?.proof??null, passwordStore: arg("--password-store", "basic"),
 });
 process.env.YAOS_JOURNAL_ID = journal.journalId;
 snapshotHarness(OUT);
 const capturedSnapshot=JSON.parse(readFileSync(join(OUT,"harness-snapshot.json"),"utf8"));
 journal.append("session.inputs", { snapshotSha256: fileHash(join(OUT,"harness-snapshot.json")), snapshot: capturedSnapshot });
 if(replayCapture)journal.append("replay.harness-preflight",verifyReplayHarnessInputs(replayCapture,capturedSnapshot));
 networkRecording = await prepareNetworkRecording({out:OUT,label:LABEL,port:PORT,devices:DEVICE_COUNT,seed:SEED,planFile:arg("--network-plan"),replayDir:arg("--network-replay")});
	const build = arg("--build");
	const relay = arg("--relay");
	let origDir;
	if (!flag("--reuse")) {
		if (!build || !relay) { console.error("usage: see header (--build and --relay for a fresh pair)"); process.exit(2); }
		log(`setup ${LABEL}: vault seed ${VSEED}, build ${build}`);
  // A setup exception can already have changed a native app. Preserve that
  // attempt rather than resetting its physical profile in a blind retry.
  journal.append("setup.attempt.begin",{attempt:1});
  try { origDir = await setupFresh(build, relay); journal.append("setup.attempt.end",{attempt:1,status:"passed",vaultName:sessionVaultName}); }
  catch (e) { journal.append("setup.attempt.end",{attempt:1,status:"failed",error:String(e?.message??e)}); throw e; }
	} else { origDir = join(homedir(), "yaos-bench", "originals", `fo-g${VSEED}`); await networkRecording.ready(); }
	const devs = {};
	for (const k of DEVICE_KEYS) devs[k] = await new Dev(`${LABEL}-${k}`).connect();
	for (const [k, d] of Object.entries(devs)) {
		const running = await d.ev(`document.title.match(/Obsidian v?([0-9.]+)/)?.[1] ?? null`);
		if (running !== ASAR) throw new HarnessError(`${k}: asked for Obsidian ${ASAR}, running ${running}`);
	}
	const orig = readNotes(origDir);
	const traceSrc = TRACE ? readFileSync(new URL("./tracer.js", import.meta.url), "utf8") : null;
	const w = new World({ devs, orig, rng: rngOf(SEED), out: OUT, traceSrc, label: LABEL });
	w.journal = journal; w.networkRecording = networkRecording;
	w.rapidQuitFocusHotkey=RAPID_QUIT_FOCUS_MODE;
 w.watcherNativeBurst=flag("--watcher-native-burst");
 w.pluginNativeBurst=flag("--plugin-native-burst");
	if(RAPID_QUIT_FOCUS_MODE)for(const[key,d]of Object.entries(devs))journal.append("rapid-quit.focus-fixture",{device:key,...await verifyRapidQuitFocusFixture(d)});
 const deviceInputs=Object.fromEntries(Object.entries(devs).map(([key,d])=>[key,{name:d.name,port:d.port,vault:d.vault,proxy:d.proxy,installedBuildSha256:fileHash(join(d.vault,".obsidian/plugins/yaos/main.js")),inputAssets:captureDeviceInputs(d.vault)}]));
 journal.append("session.ready", {vaultName:sessionVaultName,devices:deviceInputs});
 if(replayCapture)for(const key of DEVICE_KEYS)journal.append("replay.device-ready",verifyReplayDeviceInputs(replayCapture,key,deviceInputs[key].inputAssets,{variant:flag("--replay-variant")}));
	// Fresh sessions stay fresh. A preparatory graceful quit would hide the native SecretStorage commit gap.
	writeFileSync(join(OUT, "setup-lifecycle.json"), JSON.stringify({ warmSetupQuit: false, firstSession: !flag("--reuse"), vaultName: sessionVaultName }, null, 2));
	// The start state: every device holds the originals and reads synced.
	for (const k of DEVICE_KEYS) {
		const end = Date.now() + 180_000;
		while (diffNotes(origDir, devs[k].vault).length && Date.now() < end) await sleep(500);
		if (diffNotes(origDir, devs[k].vault).length) { log(`start: ${k} does not hold the originals: ${diffNotes(origDir, devs[k].vault).slice(0, 5)}`); process.exit(3); }
	}
	if (!(await settle(w, { settleMs: 3000 }))) { log("start: devices never settled"); await saveEvidence(w, { start: true, violations: w.violations }, OUT); process.exit(3); }
	// A note open on each device, so the tracer can be installed from the first action (setup, as the other experiments do).
	const smallest = [...orig].filter(([x]) => !isFolderNote(x)).sort((x, y) => x[1].length - y[1].length)[0][0];
	for (const d of Object.values(devs)) { if (!(await d.leaves()).some((l) => l.type === "markdown")) await d.clickRow(rowOf(smallest)); await sleep(1500); await d.ensureTracer(traceSrc); await observeNativeSaveReads(d); }
	const result = { clockBasis:'monotonic', devices: DEVICE_COUNT, vaultName: sessionVaultName, label: LABEL, seed: SEED, profile: PROFILE, obsidianVersion: ASAR, vaultSeed: VSEED, steps: 0, groups: [], violations: w.violations, harnessError: null };
	if(RAPID_QUIT_FOCUS_MODE)result.rapidQuitFocusHotkey=RAPID_QUIT_FOCUS;
	const next = planner(w);
	const groups = [];
	try {
		const N = REPLAY ? REPLAY.length : STEPS;
		for (let i = 0; i < N; i++) {
			const g = REPLAY ? REPLAY[i] : await next(PROFILE);
			journal.append("group.plan", {groupId:i,group:g});
			groups.push(g);
			log(`group ${i}: ${g.op}`);
			const t0 = process.hrtime.bigint();
			let slow = false;
			for (const [stepId,step] of g.steps.entries()) {
				journal.append("step.begin",{groupId:i,stepId,actions:step.length});
				for (const d of Object.values(devs)) { await d.ensureTracer(traceSrc); await observeNativeSaveReads(d); }
				const outcomes = await Promise.allSettled(step.map((a,actionIndex) => {
     const actionId = `${i}:${stepId}:${actionIndex}`;
     return withCdpContext({phase:"action",actionId,group:i,step:stepId,device:a.dev},async()=>{
      journal.append("action.begin",{actionId,groupId:i,stepId,actionIndex,action:a});
      try { await runAction(w,a); journal.append("action.end",{actionId,status:"passed"}); }
      catch(error){ journal.append("action.end",{actionId,status:"failed",error:String(error?.message??error)}); throw error; }
     });
    }));
    journal.append("step.end",{groupId:i,stepId,status:outcomes.every(x=>x.status==="fulfilled")?"passed":"failed"});
    const failure=outcomes.find(x=>x.status==="rejected");if(failure)throw failure.reason;
				if (step.some((a) => ["reload", "restart", "net", "rapidQuitSequence"].includes(a.op))) slow = true;
				const gap = Math.max(0, ...step.map((a) => a.gap ?? 0));
				if (gap) await sleep(gap);
				for (const k of DEVICE_KEYS) await transientCheck(w, k, { disk: devs[k].disk(), leaves: await devs[k].leaves().catch(() => null) });
				if (w.violations.length) break;
			}
			if (!w.violations.length) await settle(w, { timeoutMs: slow ? 300_000 : 120_000 });
			result.steps = i + 1;
			result.groups.push({ i, op: g.op, ms: activeElapsedMs(t0) });
			journal.append("group.end",{groupId:i,violations:w.violations.length,durationMs:result.groups.at(-1).ms});
			if (w.violations.length) break;
		}
		if(RAPID_QUIT_FOCUS_MODE)writeRapidQuitTimings(w,{requireComplete:!w.violations.length});
	} catch (e) {
		result.harnessError = { message: String(e?.message ?? e), stack: String(e?.stack ?? "").split("\n").slice(0, 6) };
		log(`HARNESS ERROR ${result.harnessError.message}`);
		w.violate({ kind: "harness-error", message: result.harnessError.message });
	}
	// Preserve the failure network state for evidence; successful cleanup is also recorded.
	if (!w.violations.length) for (const k of DEVICE_KEYS) await networkRecording.cut(k,true,{reason:"successful-session-cleanup"});
	await networkRecording.snapshot();
	// The risky moments actually exercised: the tracer's file loads with a workspace event in the gap, per device.
	const traceStats = {};
	for (const [k, d] of Object.entries(devs)) { const ev = await d.traceEvents(); const t = checkTrace(ev, () => undefined); traceStats[k] = { events: ev.length, loads: t.loads, loadGaps: t.gaps, openDocInGap: t.gapOpens, attaches: t.attaches, wsLayoutChange: ev.filter((e) => e.kind === "ws.layout-change").length, wsFileOpen: ev.filter((e) => e.kind === "ws.file-open").length, adapterRename: ev.filter((e) => e.kind === "adapter.rename" || e.kind === "vault.rename").length }; }
	result.coverage = w.cov;
	result.nativeFocus = Object.fromEntries(Object.entries(devs).map(([key, d]) => [key, { checks: d.nativeFocusChecks ?? 0, switches: d.nativeFocusSwitches ?? 0, editModeSwitches: d.editModeSwitches ?? 0 }]));
	result.misclicks = Object.fromEntries(Object.entries(devs).map(([key, d]) => [key, d.misclicks ?? 0]));
	result.trace = traceStats;
	result.violations = w.violations;
	writeFileSync(join(OUT, "groups.json"), JSON.stringify(groups, null, 1));
	await saveEvidence(w, result, OUT);
	writeFileSync(join(OUT, "replay.json"), JSON.stringify(groups, null, 1));
	log(`done: ${result.steps} groups, ${w.actions.length} actions, ${w.violations.length} violations ${JSON.stringify(w.violations.map((v) => v.kind))}`);
	for (const d of Object.values(devs)) d.o.close();
	try {
		await networkRecording.close({idle:false});
		const quality=validateRecording(OUT);
		writeFileSync(join(OUT,"recording-quality.json"),JSON.stringify(quality,null,2),{mode:0o600});
	} catch(error) {
		const message=String(error?.message??error);
		w.violate({kind:"recording-error",message});
		result.harnessError ??= {message:"recording quality failed: "+message};
		result.violations=w.violations;
		writeFileSync(join(OUT,"result.json"),JSON.stringify(result,null,2));
	}
	if (w.violations.length && process.platform === "linux") {
		try { freezeDevices(Object.values(devs).map(d => d.name), join(OUT, "frozen-processes.json")); }
		catch (error) { writeFileSync(join(OUT, "freeze-error.json"), JSON.stringify({error:String(error)})); }
	}
	journal.append("session.finish",{status:w.violations.length?"failed":"passed",completedGroups:result.steps,violations:w.violations.length,harnessError:result.harnessError});
	journalFinished=true;
	process.exit(w.violations.length ? 1 : 0);
}
try { await main(); } catch(error) {
 if(journal)journal.append("session.error",{error:String(error?.message??error),stack:String(error?.stack??"")});
 throw error;
}
