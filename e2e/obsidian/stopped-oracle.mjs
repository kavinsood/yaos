// Compare stopped bench vaults against the experiment's independent final model.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {readNotes} from './restore.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export function writeExpectedText(file,expected){
 writeFileSync(file,JSON.stringify([...expected].map(([path,text])=>({path,sha256:hash(text)})),null,2));
}
export function checkModelFiles(vault,rows){
 assert.ok(Array.isArray(rows));
 for(const row of rows){
  assert.ok(typeof row.path==='string'&&!row.path.startsWith('/')&&row.path.split('/').every(p=>p&&p!=='.'&&p!=='..'));
  assert.match(row.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(row.par??[],[],'final model still has unordered input');
  assert.deepEqual(row.may??[],[],'final model still has uncertain input');
 }
 assert.equal(new Set(rows.map(r=>r.path)).size,rows.length);
 assert.deepEqual([...readNotes(vault).keys()].sort(),rows.map(r=>r.path).sort(),'shutdown changed the complete file list');
 for(const row of rows)assert.equal(hash(readFileSync(join(vault,row.path))),row.sha256,'shutdown changed '+row.path);
 return{files:rows.length,matchesModel:true};
}
export function checkStoppedDevices(names,modelFile,out){
 assert.ok(resolve(modelFile).startsWith(ROOT+'/results/')&&resolve(out).startsWith(ROOT+'/results/'));
 assert.ok(names.length>0&&names.length<=3&&new Set(names).size===names.length);
 const model=JSON.parse(readFileSync(modelFile,'utf8')),devices={};
 for(const name of names){
  assert.match(name,/^[a-z0-9][a-z0-9-]*$/);
  const d=device(name);assert.equal(resolve(d.vault),join(ROOT,'vaults',name));assert.equal(resolve(d.profile),join(ROOT,'profiles',name));
  const running=spawnSync('pgrep',['-f','--','--user-data-dir='+d.profile+'( |$)'],{encoding:'utf8'});
  assert.equal(running.status,1,'bench app must be stopped before checking '+name);
  devices[name]=checkModelFiles(d.vault,model);
 }
 writeFileSync(out,JSON.stringify({checkedAt:new Date().toISOString(),devices},null,2));
 return devices;
}
