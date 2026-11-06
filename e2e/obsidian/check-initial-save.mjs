// Require the native first-push/save window, a real failing old bundle, and exact stopped candidate vaults.
// node e2e/obsidian/check-initial-save.mjs CANDIDATE_MATRIX NEGATIVE_PHASE --build DIR [--cases 6]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {firstSaveWindows} from './first-save-trace.mjs';
import {checkStoppedDevices} from './stopped-oracle.mjs';
const [candidate,negative]=process.argv.slice(2);
const arg=(key,fallback)=>{const i=process.argv.indexOf(key);return i<0?fallback:process.argv[i+1]};
const build=arg('--build'),count=Number(arg('--cases','6'));
assert.ok(candidate&&negative&&build);assert.ok(Number.isSafeInteger(count)&&count>0);
for(const dir of [candidate,negative])assert.ok(resolve(dir).startsWith(ROOT+'/results/'));
assert.ok(resolve(build).startsWith(ROOT+'/builds/'));
const json=file=>JSON.parse(readFileSync(file,'utf8'));
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const argsOf=dir=>json(join(dir,'actions.json')).args;
const value=(args,key)=>{const i=args.indexOf(key);assert.ok(i>=0);return args[i+1]};
const namesOf=dir=>['--a','--b'].map(key=>value(argsOf(dir),key));
const trace=(dir,name)=>readFileSync(join(dir,'trace-live-'+name+'.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const windows=dir=>namesOf(dir).flatMap(name=>firstSaveWindows(trace(dir,name)).map(window=>({device:name,...window})));
const buildSha256=hash(join(build,'main.js'));
const oldSha=readFileSync(join(negative,'build.sha256'),'utf8').split(/\s/)[0];assert.match(oldSha,/^[a-f0-9]{64}$/);assert.notEqual(oldSha,buildSha256,'an actual different old bundle is required');
assert.equal(readFileSync(join(negative,'status'),'utf8').trim(),'exit 1');
const oldRows=json(join(negative,'cases/summary.json')),failed=oldRows.filter(row=>row.problems.length);
assert.equal(failed.length,1);assert.equal(failed[0].stress,2);const oldDir=resolve(failed[0].dir);assert.ok(oldDir.startsWith(resolve(negative)+'/cases/'));
const old=json(join(oldDir,'result.json'));assert.equal(old.scenario,'first-save');
assert.ok(!old.problems.some(p=>p.kind==='harness-error'));
const violation=old.problems.find(p=>p.kind==='conflict-copy');assert.ok(violation,'control must actually create a false conflict');
const oldWindows=windows(oldDir);assert.ok(oldWindows.length>0,'control must exercise the actual first-save window');
const input=json(join(oldDir,'actions.json'));const originals=resolve(value(input.args,'--orig'));assert.ok(originals.startsWith(ROOT+'/originals/'));
const copy=readFileSync(join(oldDir,'disk',violation.dev,violation.path),'utf8');
assert.ok(input.actions.filter(a=>a.a==='type-start'&&old.typedPaths.includes(a.path)&&oldWindows.some(w=>w.path===a.path)).some(a=>{const base=readFileSync(join(originals,a.path),'utf8');return copy===(a.where==='start'?a.tag[0]+base:base+a.tag[0])}),'control copy must be the first native save, not unrelated text');
const rows=json(join(candidate,'summary.json'));assert.equal(rows.length,count);assert.deepEqual(rows.map(r=>r.seed),Array.from({length:count},(_,i)=>i+1));
let riskyWindows=0,attempts=0,typedCharacters=0;
for(const row of rows){
 assert.equal(row.scenario,'first-save');assert.equal(row.stress,2);assert.deepEqual(row.problems,[]);
 const dir=resolve(row.dir);assert.ok(dir.startsWith(resolve(candidate)+'/'));
 const r=json(join(dir,'result.json'));assert.equal(r.scenario,'first-save');assert.deepEqual(r.problems,[]);
 assert.ok(Number.isSafeInteger(r.notes.firstSaveAttempts)&&r.notes.firstSaveAttempts>=1&&r.notes.firstSaveAttempts<=12);assert.equal(r.typedPaths.length,r.notes.firstSaveAttempts);assert.equal(r.notes.typedChars,8*r.notes.firstSaveAttempts);assert.ok(r.notes.nativeInputActions>=r.notes.typedChars&&r.notes.nativeFocusSwitches>=4&&r.notes.checks>0);attempts+=r.notes.firstSaveAttempts;typedCharacters+=r.notes.typedChars;
 const hits=windows(dir);assert.ok(hits.length>0,'candidate must exercise the initial-version save after its first push');riskyWindows+=hits.length;
 for(const name of namesOf(dir))assert.equal(hash(join(device(name).vault,'.obsidian/plugins/yaos/main.js')),buildSha256);
}
const last=resolve(rows.at(-1).dir),devices=checkStoppedDevices(namesOf(last),join(last,'expected-files.json'),join(candidate,'post-stop-initial-save.json'));
console.log(JSON.stringify({version:rows[0].obsidianVersion,cases:count,attempts,typedCharacters,riskyWindows,negativeWindows:oldWindows.length,negativeControlCaught:true,buildSha256,postStopDevices:devices,violations:0}));
