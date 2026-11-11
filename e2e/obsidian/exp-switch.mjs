import {snapshotHarness} from "./source-snapshot.mjs";
// Experiment: click around the file explorer like a person (files and folders; folder-notes opens a folder's note on
// a folder click) and check, after every click, that the editor shows the clicked file's text and that no file on disk
// changed. No typing: nothing should ever be written. The oracle is the originals and the disk read with node fs.
//
//   node e2e/obsidian/exp-switch.mjs --orig <dir of the known-good files> (--device <bench device> | --vault <dir>
//        [--title garden]) [--clicks 60] [--gap 400] [--seed 1] [--hub <path>] [--peer <device>] [--out <dir>]
//        [--start <path>] [--replay <actions.json>] [--vanilla-control] [--sample-in-page]
//   --vanilla-control requires zero community plugins; it is baseline evidence, never a YAOS release proof.
//   --hub: every other click goes to that file (a big note); --start <path>: with no note open, the note opened into
//   the empty tab before the clicks (default the hub; its first load then happens in a new view); --peer: a paired
//   device whose vault must end up equal to the originals too; --out: result.json, and on a failure (or a run that hit
//   a load gap) the evidence (evidence.mjs); --replay: the clicks of a saved actions.json instead of the seeded ones.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freezeDevices } from "./freeze.mjs";
import {createSwitchRecording,preserveSwitchFailure} from "./switch-recording.mjs";
import assert from "node:assert/strict";
import { obsidian, sleep } from "./ui.mjs";
import { device } from "./bench.mjs";
import { diffNotes, readNotes } from "./restore.mjs";
import { checkTrace } from "./trace-check.mjs";
import { saveRun, target } from "./evidence.mjs";
import { nativePendingLoad } from "./switch-sample.mjs";
import { classifySwitchSample } from './switch-observation.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const ORIG = arg("--orig");
const T = target(arg);
const VAULT = T.vault;
const CLICKS = Number(arg("--clicks", 60));
const GAP = Number(arg("--gap", 400));
const HUB = arg("--hub", null);
const PEER = arg("--peer", null);
const VANILLA = process.argv.includes("--vanilla-control");
const OUT = arg("--out", null);
if (OUT) {
 assert.ok(!existsSync(join(OUT,'harness-snapshot.json')),'switch capture requires a fresh output directory');
 snapshotHarness(OUT);
}
const REPLAY = arg("--replay", null) ? JSON.parse(readFileSync(arg("--replay"), "utf8")) : null;
const SAMPLE_IN_PAGE = process.argv.includes("--sample-in-page");
const SEED = Number(arg("--seed", 1));
let seed = SEED;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

const orig = readNotes(ORIG);
const actions = [], problems = [], nativePendingSamples = [];
const recording=createSwitchRecording({out:OUT,metadata:{seed:SEED,clicks:CLICKS,gap:GAP,hub:HUB,sampleInPage:SAMPLE_IN_PAGE,orig:ORIG,device:T.device??null,peer:PEER,replay:arg("--replay",null),recordings:process.env.YAOS_RECORD_DIR??null}});
let o,hook=null,since=null,events=null,result=null;
const scope=(substep,details,fn)=>recording.around(substep,details,fn);
const freeze=()=>{
 if(OUT&&T.device&&process.platform==='linux')freezeDevices([T.device,...(PEER?[PEER]:[])],join(OUT,'frozen-processes.json'));
};
const preserve=error=>preserveSwitchFailure({out:OUT,actions,expected:orig,
 vaults:{a:VAULT,...(PEER?{b:device(PEER).vault}:{})},context:recording.context(),error,events,
 result:result??{vanillaControl:VANILLA,seed:SEED,clicks:CLICKS,gap:GAP,hub:HUB,sampleInPage:SAMPLE_IN_PAGE,replay:!!REPLAY,hook,nativePendingSamples,partial:true,harnessError:error?{message:String(error?.message??error)}:null,problems},
});
async function main(){
o = await scope('connect',{},()=>obsidian(T.title));
if(process.env.YAOS_RECORD_DIR){
 await scope('trace-runtime-enable',{},()=>o.c.send('Runtime.enable'));
 await scope('trace-binding-register',{},()=>o.c.send('Runtime.addBinding',{name:'__yaosTrace'}));
 recording.traceBindingReady();
}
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
await scope('expand-all',{setup:true},expandAll);
await sleep(300);
// Every row of the explorer, rendered or not: each note's and each folder's. A folder note has none (folder-notes
// hides it; a click on its folder opens it).
const isFolderNote = (p) => { const x = p.split("/"); return x.length > 1 && x[x.length - 1] === `${x[x.length - 2]}.md`; };
const folders = new Set();
for (const p of orig.keys()) { const x = p.split("/"); for (let k = 1; k < x.length; k++) folders.add(x.slice(0, k).join("/")); }
const files = [...[...orig.keys()].filter((p) => !isFolderNote(p)).map((path) => ({ path, folder: false })), ...[...folders].map((path) => ({ path, folder: true }))].sort((a, b) => (a.path < b.path ? -1 : 1));
console.log(`${files.length} clickable rows (${folders.size} folders)`);
const clickRow = async (path,i='setup') => {
 await scope('expand-all',{i,path},expandAll);
 await scope('reveal',{i,path},()=>reveal(path));
 await scope('native-click',{i,path},()=>o.clickFile(path));
};

// Setup: the tracer (records Obsidian's file loads and YAOS's uploads; checked at the end). It takes the prototypes
// from an open note: with none open, the start note is clicked open first.
const tracerSrc = readFileSync(new URL("./tracer.js", import.meta.url), "utf8");
if (!(await scope('existing-markdown',{},()=>o.ev(`app.workspace.getLeavesOfType("markdown").length > 0`)))) {
	await clickRow(arg("--start", null) ?? HUB ?? files.find((r) => !r.folder).path);
	await sleep(1500);
}
await scope('tracer-install',{},()=>o.ev(tracerSrc));
hook = await scope('tracer-hook',{},()=>o.ev(`window.__yt.hookYaos()`));
if (VANILLA) assert.deepEqual(await scope('vanilla-plugins',{},()=>o.ev("Object.keys(app.plugins.plugins)")), [], "vanilla controls require zero community plugins");
since = await scope('trace-start',{},()=>o.ev("Math.round(performance.now() - window.__yt.t0)"));
/** The note a click in the explorer opens into: the most recent root leaf (the explorer itself takes focus). */
// Each sample is also recorded in the trace, in the same task (where it fell relative to Obsidian's file loads).
const viewStateExpression = (i, at) => `(() => {
	const v = app.workspace.getMostRecentLeaf()?.view;
	const leaf=v?.leaf?.id, nativePending=(${nativePendingLoad.toString()})(window.__yt.events,leaf);
	window.__yt.rec("sample", { i: ${i}, at: ${at}, leaf, path:v?.file?.path, nativePending });
	return { path: v?.file?.path ?? null, viewType: v?.getViewType?.(), editor: v?.editor ? v.editor.getValue() : null, nativePending, status: document.querySelector(".status-bar")?.innerText ?? "" };
})()`;
const viewState = (i, at) => scope('view-state',{i,at},()=>o.ev(viewStateExpression(i,at)));
// Keep both observations in the renderer for the dedicated loading-window proof.
// Sending the first 2M-character response through durable CDP recording can let
// the load finish before the second command reaches the renderer.
const viewStatesInPage = i => scope('view-states',{i,ats:[60,GAP]},()=>o.ev(`(async () => {
 const samples=[];
 for(const at of [60,${GAP}]) {
  await new Promise(resolve=>setTimeout(resolve,at===60?60:${GAP}-60));
  samples.push({at,...${viewStateExpression(i,'at')}});
 }
 return samples;
})()`));

// Without the YAOS hook the attach check sees no attaches and passes vacuously.
if (!VANILLA && !/hooked/.test(hook)) problems.push({ i: "setup", kind: "tracer-not-hooked", hook });
const short = (s) => (s == null ? String(s) : JSON.stringify(s.slice(0, 50)));
const whose = (text) => { for (const [p, t] of orig) if (t === text) return p; return text === "" ? "<empty>" : "<no original>"; };
const checkDisk = (i) => {
	const disk = readNotes(VAULT);
	for (const [p, t] of orig) if (disk.get(p) !== t) problems.push({ i, kind: "disk-changed", path: p, nowIsOrigOf: disk.has(p) ? whose(disk.get(p)) : "<missing>" });
	for (const p of disk.keys()) if (!orig.has(p)) problems.push({ i, kind: "new-file", path: p });
};
const N = REPLAY ? REPLAY.length : CLICKS;
for (let i = 0; i < N; i++) {
	const row = REPLAY ? REPLAY[i] : HUB && i % 2 === 0 ? { path: HUB, folder: false } : files[Math.floor(rnd() * files.length)];
	recording.plan(i,{ path: row.path, folder: row.folder, gap: GAP });
	actions.push({ path: row.path, folder: row.folder, gap: GAP });
	await clickRow(row.path,i).catch((e) => problems.push({ i, kind: "click-failed", row, e: String(e) }));
	const samples = SAMPLE_IN_PAGE ? await viewStatesInPage(i) : [];
	if (!SAMPLE_IN_PAGE) for (const at of [60, GAP]) {
		await sleep(at === 60 ? 60 : GAP - 60);
		samples.push({ at, ...(await viewState(i, at)) });
	}
	const s = samples[samples.length - 1];
	const line = `${String(i).padStart(3)} click ${row.folder ? "folder" : "file  "} ${row.path} -> view ${s.path} (${s.viewType})`;
	const before = problems.length;
	if (!row.folder && s.path !== row.path) problems.push({ i, kind: "did-not-open", clicked: row.path, view: s.path });
	for (const x of samples) {
		const state = classifySwitchSample(x, orig);
		if (state === 'native-pending') nativePendingSamples.push({i,at:x.at,...x.nativePending});
		else if (state === 'wrong') problems.push({ i, kind: x === s ? "editor-shows-wrong-text" : "transient-wrong-text", at: x.at, clicked: row.path, view: x.path, editorIsOrigOf: whose(x.editor) });
	}
	checkDisk(i);
	console.log(problems.length > before ? `${line}  !! ${JSON.stringify(problems.slice(before))}` : line);
	recording.end(i);
	if(problems.length){preserve();freeze();recording.finish('failed');return 1;}
}
await sleep(3000);
// Preserve rapid-click spacing above. Once actions end, require the last native
// load to finish and its editor to be exact; pending is never an eventual pass.
let finalSample = await viewState(N, 0);
const settleDeadline = Date.now() + 20_000;
while (finalSample.nativePending && classifySwitchSample(finalSample, orig) !== 'wrong' && Date.now() < settleDeadline) {
	checkDisk('settling');
	await sleep(50);
	finalSample = await viewState(N, 0);
}
const settledEditor = !finalSample.nativePending && classifySwitchSample(finalSample, orig) === 'exact';
if (!settledEditor) problems.push({ i: 'end', kind: finalSample.nativePending ? 'native-load-did-not-settle' : 'editor-shows-wrong-text', view: finalSample.path, editorIsOrigOf: whose(finalSample.editor) });
checkDisk("end");
if (PEER) {
	// The paired device: once the network settles it holds the originals too.
	const pv = device(PEER).vault;
	let diff = diffNotes(ORIG, pv);
	for (let k = 0; k < 120 && diff.length; k++) { await sleep(500); diff = diffNotes(ORIG, pv); }
	if (diff.length) problems.push({ i: "end", kind: "peer-diverged", peer: PEER, diff });
}
if(problems.length){preserve();freeze();recording.finish('failed');return 1;}
events = JSON.parse(await scope('trace-read',{},()=>o.ev(`JSON.stringify(window.__yt.events.filter((e) => e.t >= ${since}))`)));
const trace = checkTrace(events, (p) => orig.get(p));
problems.push(...trace.bad);
result = { vanillaControl: VANILLA, seed: SEED, clicks: N, gap: GAP, hub: HUB, sampleInPage: SAMPLE_IN_PAGE, replay: !!REPLAY, hook, nativePendingSamples, settledEditor, trace: { loads: trace.loads, loadsWithAnEventInTheGap: trace.gaps, openDocsInTheGap: trace.gapOpens, attaches: trace.attaches, nativePendingSamples:nativePendingSamples.length }, problems };
console.log(JSON.stringify(result, null, 1));
if(problems.length){preserve();freeze();}
else await saveRun(OUT, { o, result, actions, events, expected: orig, orig, vault: VAULT, keepTrace: trace.gaps > 0 });
recording.finish(problems.length?'failed':'passed');
return problems.length?1:0;
}
let exitCode=1;
try{exitCode=await main();}
catch(error){
 problems.push({kind:'harness-error',message:String(error?.message??error)});
 // The renderer may be hung. Persist replay/context and independent filesystem
 // evidence without waiting for any further CDP response, then freeze the pair.
 try{preserve(error);}catch(evidenceError){console.error('switch failure evidence:',String(evidenceError));}
 try{freeze();}catch(freezeError){if(OUT)writeFileSync(join(OUT,'freeze-error.json'),JSON.stringify({error:String(freezeError)}),{mode:0o600});}
 try{recording.finish('failed');}catch(recordingError){console.error('switch recorder failure:',String(recordingError));}
 console.error(error);
}
finally{o?.close();recording.close();}
process.exit(exitCode);
