// Permanent native regression gate for reproduced drawing, lifecycle and native outside-reload failures.
// npm run test:obsidian-regressions -- --build DIR --relay URL --out DIR
//   --negative-drawing DIR --negative-conversion DIR --negative-reload DIR --negative-first-save DIR --negative-save-read DIR --negative-explorer-panel DIR --negative-root-command DIR --negative-editor-focus DIR --negative-external-merge DIR --negative-external-large DIR --negative-folder-watchers DIR --negative-quit DIR --negative-worker DIR --negative-uncommitted DIR --negative-worker-quit DIR --negative-external DIR --negative-plugin DIR --negative-key DIR [--versions 1.14.5,1.15.0]
// Negative directories must be real failing captures accepted by each validator. Re-prove controls when the bench changes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, loadavg } from "node:os";
import { join } from "node:path";
import { down } from "./bench.mjs";
import {finalizeNetworkRecording} from './recording-session.mjs';
import {validateRecording} from './check-recording.mjs';
import { sleep } from "./ui.mjs";
import {freezeDevices} from './freeze.mjs';
import {inputStamp,moduleInputs,reuseCheckpoint,sealCheckpoint} from './checkpoint.mjs';
import {existsSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
const arg = (key, fallback) => { const i = process.argv.indexOf(key); return i < 0 ? fallback : process.argv[i + 1]; };
const build = arg("--build"), relay = arg("--relay"), out = arg("--out");
const versions = arg("--versions", "1.14.5,1.15.0").split(",");
const label = arg("--label", `regress-${Date.now().toString(36)}`);
const port = arg("--port", "9451"), rows = [];
const resumeFrom=arg('--resume-from');
const root=join(homedir(),'yaos-bench');
if(resumeFrom){assert.ok(resolve(resumeFrom).startsWith(root+'/results/'));assert.notEqual(resolve(resumeFrom),resolve(out));assert.ok(!existsSync(out)||readdirSync(out).length===0,'retry output must be fresh');}
assert.ok(build && relay && out, "--build, --relay, --out are required");
const cases = [
 { name: "drawing", drawing: "qa drawing.excalidraw.md", negative: arg("--negative-drawing"), validator: "check-drawing.mjs" },
 { name: "drawing-conversion", drawing: "qa drawing.md", convert: true, negative: arg("--negative-conversion"), validator: "check-drawing.mjs" },
 { name: "dirty-reload", replay: "delete-restore-dirty-reload-continue.json", devices: 3, vaultSeed: "2", negative: arg("--negative-reload"), validator: "check-dirty-reload.mjs", candidateFirst: true },
 { name: "first-save", editing: "first-save", negative: arg("--negative-first-save"), validator: "check-initial-save.mjs" },
 { name: "save-read", editing: "concurrent", negative: arg("--negative-save-read"), validator: "check-save-read.mjs" },
 { name: "explorer-panel", replay: "explorer-hidden-panel.json", negative: arg("--negative-explorer-panel"), validator: "check-explorer-panel.mjs", candidateFirst: true, stopBeforeValidation: true },
 { name: "root-command", replay: "sidebar-root-command.json", negative: arg("--negative-root-command"), validator: "check-root-command.mjs", candidateFirst: true, stopBeforeValidation: true },
 { name: "editor-focus", replay: "editor-link-focus.json", negative: arg("--negative-editor-focus"), validator: "check-editor-focus.mjs", candidateFirst: true, stopBeforeValidation: true },
 { name: "external-merge", replay: "external-clean-prefix.json", negative: arg("--negative-external-merge"), negativeLarge: arg("--negative-external-large"), validator: "check-external-merge.mjs", candidateFirst: true, stopBeforeValidation: true },
 { name: "folder-watchers", replay: "folder-move-outside-overwrite.json", negative: arg("--negative-folder-watchers"), validator: "check-folder-watchers.mjs", candidateFirst: true, stopBeforeValidation: true },
 { name: "first-session", replay: "first-session-crash.json", negative: arg("--negative-key"), validator: "check-first-session.mjs", candidateFirst: true },
 { name: "plugin", replay: "plugin-dirty.json", negative: arg("--negative-plugin"), validator: "check-plugin-cycle.mjs", candidateFirst: true },
 { name: "external", replay: "external-contract.json", negative: arg("--negative-external"), validator: "check-external.mjs", candidateFirst: true },
 { name: "quit", replay: "rapid-quit-window.json", negative: arg("--negative-quit"), validator: "check-relaunch.mjs", mode: "700" },
 { name: "worker", replay: "worker-recovery.json", negative: arg("--negative-worker"), validator: "check-worker-recovery.mjs", mode: "durable" },
 { name: "uncommitted", replay: "worker-uncommitted.json", negative: arg("--negative-uncommitted"), validator: "check-worker-recovery.mjs", mode: "uncommitted" },
 { name: "worker-quit-durable", replay: "worker-quit-durable.json", negative: arg("--negative-worker-quit"), validator: "check-worker-quit.mjs", mode: "durable", quitAfterFault: true },
 { name: "worker-quit-uncommitted", replay: "worker-quit-uncommitted.json", negative: arg("--negative-worker-quit"), validator: "check-worker-quit.mjs", mode: "uncommitted", quitAfterFault: true },
 { name: "worker-quit-siblings", replay: "worker-quit-siblings-atomic.json", negative: arg("--negative-sibling-quit"), validator: "check-sibling-quit.mjs", candidateFirst: true, stopBeforeValidation: true },
];
const selectedNames = arg('--cases', cases.map(test => test.name).join(',')).split(',');
assert.ok(selectedNames.length && new Set(selectedNames).size === selectedNames.length && selectedNames.every(name => cases.some(test => test.name === name)), 'unknown or duplicate regression case');
const selectedCases = cases.filter(test => selectedNames.includes(test.name));
for (const test of selectedCases) { assert.ok(test.negative, `a failing control is required for ${test.name}`); if (test.name === "external-merge") assert.ok(test.negativeLarge, "the measured large-note bounded control is required"); }
mkdirSync(out, { recursive: true });
function run(file, args, log, env) {
 const child = spawnSync(process.execPath, [new URL(file, import.meta.url).pathname, ...args], {
  encoding: "utf8", timeout: 25 * 60_000, maxBuffer: 64 << 20, env,
 });
 writeFileSync(log, `${child.stdout ?? ""}\n${child.stderr ?? ""}`);
 assert.equal(child.status, 0, `${file} failed: ${log}; bench devices preserved`);
 return child.stdout;
}
for (const version of versions) for (const test of selectedCases) {
 if(test.name==="worker-quit-siblings")test.replay=version==="1.15.0"?"worker-quit-siblings-atomic-cleanbase.json":"worker-quit-siblings-atomic.json";
 if (["worker-quit-durable", "worker-quit-uncommitted"].includes(test.name)) test.replay = `${test.name}${version === "1.15.0" ? "-pipelined" : ""}.json`;
 while (loadavg()[0] >= 7.5) { console.log("waiting for load <7.5"); await sleep(30_000); }
 if(test.name==="folder-watchers")test.replay=version==="1.15.0"?"folder-move-outside-overwrite-native-burst.json":"folder-move-outside-overwrite.json";
 const name = `${label}-${version.replaceAll(".", "")}-${test.name}`;
 const dir = join(out, `${version}-${test.name}`);
 const env = { ...process.env, OBSIDIAN_APP: join(homedir(), "yaos-bench/apps", version, "obsidian") };
 const entry=test.editing?'edit-matrix.mjs':test.drawing?'exp-excalidraw.mjs':'exp-fileops.mjs';
 const context={config:{test,version,relay,port,node:process.version,platform:process.platform,arch:process.arch},files:[
  ...moduleInputs([entry,test.validator,...(test.replay?['replays/'+test.replay]:[])].map(f=>new URL(f,import.meta.url).pathname)),
  new URL('./fast-regressions.mjs',import.meta.url).pathname,new URL('./checkpoint.mjs',import.meta.url).pathname,
  join(build,'main.js'),join(build,'manifest.json'),env.OBSIDIAN_APP,
  join(root,'apps',version,'resources/app.asar'),join(root,'apps',version,'resources/obsidian.asar'),
  test.negative,...(test.negativeLarge?[test.negativeLarge]:[]),
 ]};
 context.before=inputStamp(context);
 if(resumeFrom){const previous=reuseCheckpoint(join(resumeFrom,`${version}-${test.name}`),dir,context);if(previous.reused){rows.push(previous.row);writeFileSync(join(out,'summary.json'),JSON.stringify(rows,null,2));console.log(`${version} ${test.name}: retained verified passed case`);continue;}console.log(`${version} ${test.name}: fresh run (${previous.reason})`);}
 mkdirSync(dir, { recursive: true });
 try {
  if(test.editing){
   run("edit-matrix.mjs", [...(test.editing === "first-save" && version === "1.15.0" ? ["--native-first-save-burst"] : []), "--label", name, "--build", build, "--relay", relay, "--out", dir,
    "--asar", version, "--port", port, "--scenarios", test.editing, "--seeds", test.editing==="first-save"?"6":"2", "--stress", test.editing==="first-save"?"2":"0", ...(test.name==="save-read" && version==="1.15.0" ? ["--native-save-read"] : [])], join(dir,"gate.log"),env);
  }else if(test.drawing){
   run("exp-excalidraw.mjs", ["--label", name, "--build", build, "--relay", relay, "--out", dir,
    "--asar", version, "--drawing-name", test.drawing, "--concurrent", ...(test.convert?["--convert"]:[])], join(dir,"gate.log"),env);
  }else{
   run("exp-fileops.mjs", [...(test.name === "plugin" && version === "1.15.0" ? ["--plugin-native-burst"] : []), "--label", name, "--build", build, "--relay", relay, "--out", dir,
    "--asar", version, "--port", port, "--profile", "disrupt", "--seed", "91", "--vault-seed", test.vaultSeed ?? "1", "--devices", String(test.devices ?? 2),
    "--replay", new URL(`./replays/${test.replay}`, import.meta.url).pathname, ...(test.name==="quit"?["--rapid-quit-focus-hotkey"]:[]), ...(test.name==="folder-watchers"&&version==="1.15.0"?["--watcher-native-burst"]:[])], join(dir, "gate.log"), env);
  }
  const validationArgs = test.editing ? [dir, test.negative, "--build", build, "--cases", test.editing==="first-save"?"6":"2"] : test.drawing || test.candidateFirst ? [dir, test.negative] : test.quitAfterFault ? [dir, test.mode, test.negative] : [test.negative, dir, test.mode];
  if(test.negativeLarge)validationArgs.push(test.negativeLarge);
  if(test.stopBeforeValidation)for(const key of ['a','b'])await down(`${name}-${key}`);
  const proof = JSON.parse(run(test.validator, validationArgs, join(dir, "validation.log"), env));
  const row={ version, case: test.name, proof, status: "passed" };
  if(!test.stopBeforeValidation)for(const key of ["a","b","c"].slice(0,test.devices??2))await down(`${name}-${key}`);
  if(!test.editing&&!test.drawing){
   await finalizeNetworkRecording(dir);
   const quality=validateRecording(dir,{requireFinished:true});
   assert.ok(quality.recordingQualityGreen&&quality.sessionPassed&&quality.network.every(n=>n.complete));
   writeFileSync(join(dir,'recording-quality-final.json'),JSON.stringify(quality,null,2),{mode:0o600});
   row.recordingQualityGreen=true;
  }
  if(test.name==="dirty-reload")run(test.validator,validationArgs,join(dir,"post-stop-validation.log"),env);
  const roots=[];
  for(const key of ['a','b','c'].slice(0,test.devices??2))for(const p of [join(root,'devices',name+'-'+key+'.json'),join(root,'vaults',name+'-'+key),join(root,'profiles',name+'-'+key),join(root,'xdg',name+'-'+key)])if(existsSync(p))roots.push(p);
  for(const key of readdirSync(join(root,'keys')))if(key.startsWith('recovery-'+new URL(relay).host+'-'+name+'-'))roots.push(join(root,'keys',key));
  assert.ok(roots.length>=8,'passed native case must retain its physical profiles and vaults');
  sealCheckpoint(dir,context,roots,row);
  rows.push(row);
 } catch (e) {
  rows.push({ version, case: test.name, status: "failed", error: String(e?.message ?? e) });
  writeFileSync(join(out, "summary.json"), JSON.stringify(rows, null, 2));
  if(process.platform==='linux'){try{freezeDevices(['a','b','c'].slice(0,test.devices??2).map(key=>name+'-'+key),join(dir,'frozen-validation-processes.json'))}catch(error){writeFileSync(join(dir,'freeze-error.json'),JSON.stringify({error:String(error)}))}}
  throw e;
 }
 writeFileSync(join(out, "summary.json"), JSON.stringify(rows, null, 2));
 console.log(`${version} ${test.name}: passed with validated risky-window coverage`);
}
