// Preserve the exact on-disk harness at each fresh process start, not only at queue creation.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export function snapshotHarness(out){
 const destination=resolve(out);
 if(!destination.startsWith(join(homedir(),'yaos-bench/results/')))throw new Error('source snapshots require an isolated bench result directory');
 const root=fileURLToPath(new URL('.',import.meta.url)),files={};
 const walk=(dir,prefix='')=>{for(const entry of readdirSync(dir,{withFileTypes:true})){
  const rel=prefix+entry.name,path=join(dir,entry.name);
  if(entry.isDirectory())walk(path,rel+'/');
  else if(/\.(?:mjs|js|json|sh|md|css|ts)$/.test(entry.name)){
   const bytes=readFileSync(path),target=join(destination,'harness',rel);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,bytes);
   files[rel]=createHash('sha256').update(bytes).digest('hex');
  }
 }};walk(root);
 const gitHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
 const patch=execFileSync('git',['diff','HEAD','--','e2e/obsidian'],{cwd:fileURLToPath(new URL('../..',import.meta.url)),encoding:'utf8'});
 writeFileSync(join(destination,'harness-patch.diff'),patch);
 writeFileSync(join(destination,'harness-snapshot.json'),JSON.stringify({at:new Date().toISOString(),gitHead,dirty:patch.length>0,files},null,2));
}
