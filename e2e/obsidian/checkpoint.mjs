// Reuse evidence, never a failed experiment. No app operations occur here.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => JSON.stringify(value, (_k,v) => v && typeof v==='object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v);
const hash = value => digest(canonical(value));
const receiptName = 'passed-checkpoint.json';
export function fileTree(root, excludeReceipt=false) {
 const files={};
 function walk(path,rel) {
  const st=lstatSync(path);assert.ok(!st.isSymbolicLink(),'checkpoint inputs must not be symlinks: '+path);
  if(st.isDirectory()) {files[rel+'/']=null;for(const n of readdirSync(path).sort())if(!(excludeReceipt&&!rel&&n===receiptName))walk(join(path,n),rel?rel+'/'+n:n);}
  else {assert.ok(st.isFile(),'checkpoint requires regular files: '+path);files[rel]=digest(readFileSync(path));}
 }
 walk(resolve(root),'');return files;
}
// Follow local imports, URL resources, and literal child scripts. Callers must
// explicitly list computed/runtime inputs as well.
export function moduleInputs(entries) {
 const files=new Set();
 function visit(file) {
  file=resolve(file);if(files.has(file))return;assert.ok(existsSync(file),'missing test input: '+file);files.add(file);
  if(!/\.(?:mjs|js|ts)$/.test(file))return;
  const source=readFileSync(file,'utf8');
  for(const match of source.matchAll(/["']((?:\.\.?\/)?[a-zA-Z0-9_./-]+\.(?:mjs|js|json|css|ts))["']/g)) {
   const candidate=resolve(dirname(file),match[1]);if(existsSync(candidate)&&lstatSync(candidate).isFile())visit(candidate);
  }
 }
 for(const file of entries)visit(file);return [...files].sort();
}
export function inputStamp({files,config}) {
 return {config:JSON.parse(canonical(config)),files:Object.fromEntries([...new Set(files.map(p=>resolve(p)))].sort().map(p=>[p,fileTree(p)]))};
}
function noLiveProfiles(roots) {
 if(process.platform!=='linux')return;
 const profiles=roots.filter(p=>p.includes('/yaos-bench/profiles/'));
 if(!profiles.length)return;
 for(const pid of readdirSync('/proc').filter(p=>/^\d+$/.test(p))) {
  let args;try{args=readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');}catch{continue;}
  assert.ok(!profiles.some(p=>args.includes('--user-data-dir='+p)),'checkpoint profile is still running: '+pid);
 }
}
export function sealCheckpoint(dir,context,roots,row) {
 assert.equal(row.status,'passed');assert.equal(row.proof.violations,0);noLiveProfiles(roots);
 const inputs=inputStamp(context);if(context.before)assert.equal(hash(inputs),hash(context.before),'test inputs changed during the experiment');
 const receipt={schema:1,status:'passed',inputs,artifacts:fileTree(dir,true),roots:Object.fromEntries(roots.map(p=>[resolve(p),fileTree(p)])),row};
 writeFileSync(join(dir,receiptName),JSON.stringify(receipt,null,2),{flag:'wx',mode:0o600});return receipt;
}
export function reuseCheckpoint(source,destination,context) {
 const p=join(source,receiptName);if(!existsSync(p))return {reused:false,reason:'no passed checkpoint'};
 let receipt;
 try {
  receipt=JSON.parse(readFileSync(p,'utf8'));assert.equal(receipt.schema,1);assert.equal(receipt.status,'passed');assert.equal(receipt.row.status,'passed');assert.equal(receipt.row.proof.violations,0);
  assert.equal(hash(receipt.inputs),hash(inputStamp(context)),'test inputs changed');
  assert.equal(hash(receipt.artifacts),hash(fileTree(source,true)),'evidence changed');noLiveProfiles(Object.keys(receipt.roots));
  for(const [root,files] of Object.entries(receipt.roots))assert.equal(hash(files),hash(fileTree(root)),'stopped profile/vault changed');
 }catch(e){return {reused:false,reason:String(e.message??e)};}
 assert.notEqual(resolve(source),resolve(destination),'a retry needs a fresh output directory');assert.ok(!existsSync(destination)||readdirSync(destination).length===0,'never overwrite an earlier attempt');
 mkdirSync(dirname(destination),{recursive:true});cpSync(source,destination,{recursive:true,errorOnExist:true,force:false});
 writeFileSync(join(destination,'retained-from.json'),JSON.stringify({source:resolve(source),checkpointSha256:digest(readFileSync(p)),reason:'same product, case inputs, code, evidence and stopped profiles'},null,2));
 const row={...receipt.row,retainedFrom:resolve(source)};
 writeFileSync(join(destination,receiptName),JSON.stringify({...receipt,artifacts:fileTree(destination,true),row},null,2),{mode:0o600});
 return {reused:true,row};
}
// Finish independent prefilters after a failure; block their dependants. Native
// failures always stop experiments until evidence has been preserved/classified.
export async function runIndependentChecks(checks,run) {
 const rows=[];const ids=new Set(checks.map(c=>c.id));assert.equal(ids.size,checks.length);
 for(const c of checks)for(const d of c.dependsOn??[])assert.ok(ids.has(d),'unknown dependency: '+d);
 const pending=new Map(checks.map(c=>[c.id,c]));
 while(pending.size) {
  const ready=[...pending.values()].find(c=>(c.dependsOn??[]).every(d=>rows.some(r=>r.id===d)));assert.ok(ready,'cyclic check dependencies');pending.delete(ready.id);
  if((ready.dependsOn??[]).some(d=>rows.find(r=>r.id===d).status!=='passed')){rows.push({id:ready.id,status:'blocked'});continue;}
  try{const result=await run(ready);rows.push({id:ready.id,status:'passed',result});}
  catch(e){rows.push({id:ready.id,status:'failed',error:String(e.message??e)});if(ready.resource==='native')break;}
 }
 return {passed:rows.length===checks.length&&rows.every(r=>r.status==='passed'),rows,pending:[...pending.keys()]};
}
