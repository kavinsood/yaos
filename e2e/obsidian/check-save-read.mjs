// Native concurrent regression: require real writes from re-dirtied 1.15 saves,
// a failing old bundle with that exact copy, and complete stopped file models.
// node check-save-read.mjs CANDIDATE_MATRIX NEGATIVE_PHASE --build DIR [--cases 2]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {nativeSaveWrites} from './save-read-trace.mjs';
import {checkStoppedDevices} from './stopped-oracle.mjs';
const [candidate,negative]=process.argv.slice(2);
const arg=(key,fallback)=>{const i=process.argv.indexOf(key);return i<0?fallback:process.argv[i+1]};
const build=arg('--build'),count=Number(arg('--cases','2'));
assert.ok(candidate&&negative&&build);assert.ok(Number.isSafeInteger(count)&&count>0);
for(const dir of[candidate,negative])assert.ok(resolve(dir).startsWith(ROOT+'/results/'));
assert.ok(resolve(build).startsWith(ROOT+'/builds/'));
const json=file=>JSON.parse(readFileSync(file,'utf8'));
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const value=(args,key)=>{const i=args.indexOf(key);assert.ok(i>=0);return args[i+1]};
const namesOf=dir=>['--a','--b'].map(key=>value(json(join(dir,'actions.json')).args,key));
const writes=dir=>namesOf(dir).flatMap(name=>nativeSaveWrites(readFileSync(join(dir,'trace-live-'+name+'.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)).map(write=>({device:name,...write})));
const buildSha256=hash(join(build,'main.js'));
const negativeBuildSha256=readFileSync(join(negative,'build.sha256'),'utf8').split(/\s/)[0];
assert.match(negativeBuildSha256,/^[a-f0-9]{64}$/);assert.notEqual(negativeBuildSha256,buildSha256);
assert.equal(readFileSync(join(negative,'status'),'utf8').trim(),'exit 1');
const badRows=json(join(negative,'1.15.0/summary.json')),failed=badRows.filter(row=>row.problems.length);
assert.equal(failed.length,1);const bad=resolve(failed[0].dir);assert.ok(bad.startsWith(resolve(negative)+'/1.15.0/'));
const result=json(join(bad,'result.json'));assert.equal(result.scenario,'concurrent');assert.ok(!result.problems.some(p=>p.kind==='harness-error'));
const violation=result.problems.find(p=>p.kind==='conflict-copy');assert.ok(violation);
const missing=writes(bad).filter(w=>w.dirty&&!w.marked);assert.ok(missing.length>0,'old build must actually miss a re-dirtied save mark');
const copy=readFileSync(join(bad,'disk',violation.dev,violation.path),'utf8'),signature=copy.length+':'+JSON.stringify(copy.slice(0,40));
const copyWrite=missing.find(w=>w.device===violation.dev&&w.data===signature);assert.ok(copyWrite,'the conflict must contain the unmarked native write');
const input=json(join(bad,'actions.json')),originals=resolve(value(input.args,'--orig'));assert.ok(originals.startsWith(ROOT+'/originals/'));
const base=readFileSync(join(originals,copyWrite.path),'utf8'),at=copy.indexOf(base);assert.ok(at>=0&&copy.length>base.length,'the false copy must be a typed prefix/suffix of the original');
for(const name of namesOf(bad)){
 const expected=json(join(bad,'expected-files.json')).find(row=>row.path===copyWrite.path);assert.ok(expected);
 assert.equal(hash(join(device(name).vault,copyWrite.path)),expected.sha256,'the canonical concurrent result must match the independent model');
}
const rows=json(join(candidate,'summary.json'));assert.equal(rows.length,count);assert.deepEqual(rows.map(r=>r.seed),Array.from({length:count},(_,i)=>i+1));
let nativeWrites=0,dirtyWrites=0,typedCharacters=0;
for(const row of rows){
 assert.equal(row.scenario,'concurrent');assert.deepEqual(row.problems,[]);
 const dir=resolve(row.dir);assert.ok(dir.startsWith(resolve(candidate)+'/'));
 const r=json(join(dir,'result.json'));assert.equal(r.scenario,'concurrent');assert.equal(r.secs,60);assert.deepEqual(r.problems,[]);
 assert.ok(r.notes.typedChars>=100&&r.notes.nativeFocusSwitches>=20&&r.notes.nativeInputActions>=r.notes.typedChars&&r.notes.checks>0);
 const actual=writes(dir);assert.ok(actual.length>0,'native save writes must be exercised');assert.ok(actual.every(w=>w.marked),'every actual native save write must have its own matching mark');
 const dirty=actual.filter(w=>w.dirty).length;if(row.obsidianVersion==='1.15.0')assert.ok(dirty>0,'1.15 must actually write after its editor is re-dirtied');
 nativeWrites+=actual.length;dirtyWrites+=dirty;typedCharacters+=r.notes.typedChars;
 for(const name of namesOf(dir))assert.equal(hash(join(device(name).vault,'.obsidian/plugins/yaos/main.js')),buildSha256);
}
const last=resolve(rows.at(-1).dir),postStopDevices=checkStoppedDevices(namesOf(last),join(last,'expected-files.json'),join(candidate,'post-stop-save-read.json'));
console.log(JSON.stringify({version:rows[0].obsidianVersion,cases:count,typedCharacters,nativeWrites,dirtyWrites,negativeDirtyWrites:missing.length,negativeControlCaught:true,negativeBuildSha256,buildSha256,postStopDevices,violations:0}));
