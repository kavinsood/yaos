// Serial independent prefilters with immutable per-check evidence and selective retry.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,openSync,closeSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {homedir,loadavg} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inputStamp,reuseCheckpoint,runIndependentChecks,sealCheckpoint} from './checkpoint.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1]};
const out=arg('--out'),previous=arg('--resume-from');
const repo=fileURLToPath(new URL('../..',import.meta.url));
const all=['typecheck:client','lint','check:deps','guard:no-real-time','test:obsidian-oracle','test:client','test:sim','test:sim-suite1'];
const tasks=arg('--tasks',all.join(',')).split(',');assert.ok(tasks.length&&new Set(tasks).size===tasks.length&&tasks.every(t=>all.includes(t)));
assert.ok(out&&resolve(out).startsWith(join(homedir(),'yaos-bench/results/')));assert.ok(!existsSync(out)||readdirSync(out).length===0,'use a fresh output directory');
if(previous){assert.ok(resolve(previous).startsWith(join(homedir(),'yaos-bench/results/')));assert.notEqual(resolve(out),resolve(previous));}
const pkg=JSON.parse(readFileSync(join(repo,'package.json'),'utf8')), {scripts,...packageInputs}=pkg;
const configs=readdirSync(repo).filter(p=>p.startsWith('tsconfig')&&p.endsWith('.json')).map(p=>join(repo,p));
const baseline=['src','scripts','package-lock.json','.npmrc','.nvmrc'].map(p=>join(repo,p));
const policy=[fileURLToPath(import.meta.url),fileURLToPath(new URL('./checkpoint.mjs',import.meta.url))];
mkdirSync(out,{recursive:true});
const env={...process.env,YAOS_TEST_JOBS:'1',YAOS_SIM_JOBS:'1'};
for(const key of ['YAOS_SIM_SEEDS','YAOS_SIM_FIRST','YAOS_SIM_SHARD','YAOS_SIM_CRYPTO','YAOS_SIM_CHECKPOINTS','YAOS_SIM_MINIMIZE'])delete env[key];
const result=await runIndependentChecks(tasks.map(id=>({id})),async({id})=>{
 while(loadavg()[0]>=7.5)await new Promise(r=>setTimeout(r,30_000));
 const slug=id.replaceAll(':','-'),dir=join(out,slug);
 const extra=id==='lint'?['server','e2e','eslint.config.mts']:id==='typecheck:client'?['e2e/client']:id==='test:obsidian-oracle'?['e2e/obsidian']:[];
 const context={files:[...baseline,...policy,...configs,...extra.map(p=>join(repo,p))],config:{task:id,command:scripts[id],packageInputs,node:process.version,platform:process.platform,arch:process.arch,serial:true,fullSeedCounts:true}};
 context.before=inputStamp(context);
 writeFileSync(join(out,'status'),'running '+id+'\n');
 let retained=false;
 if(previous){const reuse=reuseCheckpoint(join(previous,slug),dir,context);retained=reuse.reused;}
 if(!retained){
  mkdirSync(dir,{recursive:true});const fd=openSync(join(dir,'log.txt'),'wx');
  const code=await new Promise((done,fail)=>{const child=spawn('npm',['run',id],{cwd:repo,env,stdio:['ignore',fd,fd]});child.once('error',fail);child.once('close',(code,signal)=>done(code??signal));}).finally(()=>closeSync(fd));
  copyFileSync(join(dir,'log.txt'),join(out,slug+'.log'));writeFileSync(join(out,slug+'-status'),'exit '+code+'\n');
  assert.equal(code,0,id+' failed; evidence kept, independent prefilters continue');
  sealCheckpoint(dir,context,[],{status:'passed',proof:{violations:0,prefilterOnly:true}});
 }
 copyFileSync(join(dir,'log.txt'),join(out,slug+'.log'));writeFileSync(join(out,slug+'-status'),'exit 0\n');return {retained};
});
writeFileSync(join(out,'summary.json'),JSON.stringify({...result,fullGate:tasks.length===all.length},null,2));
writeFileSync(join(out,'status'),result.passed?'exit 0\n':'exit 1\n');
if(!result.passed)process.exitCode=1;
