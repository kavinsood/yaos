// Experiment: click around the file explorer like a person (files and folders; folder-notes opens a folder's note on
// a folder click) and check, after every click, that the editor shows the clicked file's text and that no file on disk
// changed. No typing: nothing should ever be written. The oracle is the originals and the disk read with node fs.
//
//   node e2e/obsidian/exp-switch.mjs --orig <dir of the known-good files> [--vault ~/Documents/garden] [--clicks 60]
//        [--gap 400] [--seed 1] [--hub <path>]   (--hub: every other click goes to that file, e.g. a big note)
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { obsidian, sleep } from "./ui.mjs";
import { readNotes } from "./restore.mjs";
import { checkTrace } from "./trace-check.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const ORIG = arg("--orig");
const VAULT = arg("--vault", join(homedir(), "Documents/garden"));
const CLICKS = Number(arg("--clicks", 60));
const GAP = Number(arg("--gap", 400));
const HUB = arg("--hub", null);
let seed = Number(arg("--seed", 1));
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

const orig = readNotes(ORIG);
const o = await obsidian(arg("--title", "garden"));
// Setup: the tracer (records Obsidian's file loads and YAOS's uploads; checked at the end).
await o.ev(readFileSync(new URL("./tracer.js", import.meta.url), "utf8"));
const since = await o.ev("Math.round(performance.now() - window.__yt.t0)");
// Setup (not the scenario): expand every folder so each file and folder has a row to click. A folder click collapses
// its folder again, so this runs before every click.
const expandAll = () => o.ev(`(() => { const v = app.workspace.getLeavesOfType("file-explorer")[0].view; for (const it of Object.values(v.fileItems)) if (it.setCollapsed && it.collapsed) it.setCollapsed(false); })()`);
/** Setup: the explorer renders only some rows (a virtual list); re-open the folders above `path` until its row renders. */
const reveal = (path) => o.ev(`(async () => {
	const p = ${JSON.stringify(path)};
	const v = app.workspace.getLeavesOfType("file-explorer")[0].view;
	const row = () => document.querySelector(\`.nav-file-title[data-path="\${CSS.escape(p)}"], .nav-folder-title[data-path="\${CSS.escape(p)}"]\`);
	const parts = p.split("/");
	for (let i = 1; i < parts.length && !row(); i++) {
		const it = v.fileItems[parts.slice(0, i).join("/")];
		if (!it?.setCollapsed) continue;
		if (!it.collapsed) await it.setCollapsed(true, false);
		await it.setCollapsed(false, false);
	}
	await new Promise((r) => requestAnimationFrame(() => r()));
	return !!row();
})()`);
await expandAll();
await sleep(300);
const rows = await o.ev(`[...document.querySelectorAll(".nav-file-title[data-path], .nav-folder-title[data-path]")].filter(e => e.getBoundingClientRect().height > 0).map(e => ({ path: e.dataset.path, folder: e.classList.contains("nav-folder-title") }))`);
const files = rows.filter((r) => !r.folder || r.path !== "/");
console.log(`${files.length} clickable rows (${files.filter((r) => r.folder).length} folders)`);

/** The note a click in the explorer opens into: the most recent root leaf (the explorer itself takes focus). */
const viewState = () => o.ev(`(() => {
	const v = app.workspace.getMostRecentLeaf()?.view;
	return { path: v?.file?.path ?? null, viewType: v?.getViewType?.(), editor: v?.editor ? v.editor.getValue() : null, status: document.querySelector(".status-bar")?.innerText ?? "" };
})()`);

const problems = [];
const short = (s) => (s == null ? String(s) : JSON.stringify(s.slice(0, 50)));
const whose = (text) => { for (const [p, t] of orig) if (t === text) return p; return text === "" ? "<empty>" : "<no original>"; };
const checkDisk = (i) => {
	const disk = readNotes(VAULT);
	for (const [p, t] of orig) if (disk.get(p) !== t) problems.push({ i, kind: "disk-changed", path: p, nowIsOrigOf: disk.has(p) ? whose(disk.get(p)) : "<missing>" });
	for (const p of disk.keys()) if (!orig.has(p)) problems.push({ i, kind: "new-file", path: p });
};
for (let i = 0; i < CLICKS; i++) {
	const row = HUB && i % 2 === 0 ? { path: HUB, folder: false } : files[Math.floor(rnd() * files.length)];
	await expandAll();
	await reveal(row.path);
	await o.clickFile(row.path).catch((e) => problems.push({ i, kind: "click-failed", row, e: String(e) }));
	const samples = [];
	for (const at of [60, GAP]) {
		await sleep(at === 60 ? 60 : GAP - 60);
		samples.push({ at, ...(await viewState()) });
	}
	const s = samples[samples.length - 1];
	const want = s.path ? orig.get(s.path) : undefined;
	const line = `${String(i).padStart(3)} click ${row.folder ? "folder" : "file  "} ${row.path} -> view ${s.path} (${s.viewType})`;
	const before = problems.length;
	if (!row.folder && s.path !== row.path) problems.push({ i, kind: "did-not-open", clicked: row.path, view: s.path });
	if (s.path && s.editor !== null && s.editor !== want) problems.push({ i, kind: "editor-shows-wrong-text", clicked: row.path, view: s.path, editorIsOrigOf: whose(s.editor) });
	for (const x of samples) {
		if (x.path && x.editor !== null && x.editor !== orig.get(x.path) && x !== s) problems.push({ i, kind: "transient-wrong-text", at: x.at, view: x.path, editorIsOrigOf: whose(x.editor) });
	}
	checkDisk(i);
	console.log(problems.length > before ? `${line}  !! ${JSON.stringify(problems.slice(before))}` : line);
}
await sleep(3000);
checkDisk("end");
const trace = checkTrace(JSON.parse(await o.ev(`JSON.stringify(window.__yt.events.filter((e) => e.t >= ${since}))`)), (p) => orig.get(p));
problems.push(...trace.bad);
console.log(JSON.stringify({ clicks: CLICKS, gap: GAP, hub: HUB, trace: { loads: trace.loads, loadsWithAnEventInTheGap: trace.gaps, attaches: trace.attaches }, problems }, null, 1));
o.close();
process.exit(problems.length ? 1 : 0);
