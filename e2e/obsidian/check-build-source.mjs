// Test/model corrections may retain actual native proof only after an independently hashed identical rebuild.
import assert from'node:assert/strict';
import{readFileSync}from'node:fs';
import{createHash}from'node:crypto';
import{execFileSync}from'node:child_process';
import{join,resolve}from'node:path';
import{fileURLToPath}from'node:url';
import{ROOT}from'./bench.mjs';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
export function checkBuildSource(build,proofFile){
 assert.ok(resolve(build).startsWith(ROOT+'/builds/'));
 git('diff','--exit-code','HEAD','--','src');
 const source=readFileSync(join(build,'source'),'utf8').trim(),tree=git('rev-parse','HEAD:src'),bundle=hash(join(build,'main.js'));
 if(tree===git('rev-parse',source+':src'))return{mode:'identical-source',candidateSource:source,buildSha256:bundle};
 assert.ok(proofFile,'source differs: an identical rebuild proof is required for test/model-only corrections');
 assert.ok(resolve(proofFile).startsWith(ROOT+'/results/'));
 const proof=JSON.parse(readFileSync(proofFile,'utf8'));
 assert.equal(proof.candidateSource,source);assert.equal(proof.candidateSha256,bundle);assert.equal(proof.rebuiltSha256,bundle);
 assert.equal(proof.runtimeBytesIdentical,true);assert.equal(proof.rebuiltSrcTree,tree);
 assert.equal(git('rev-parse',proof.rebuiltSource+':src'),tree);
 git('merge-base','--is-ancestor',proof.rebuiltSource,'HEAD');
 const changed=git('diff','--name-only',source,'HEAD','--','src').split('\n').filter(Boolean).sort();
 assert.ok(changed.length>0&&changed.every(p=>p.endsWith('.test.ts')||p.includes('/testkit/')||p.startsWith('src/sim/')),'application runtime source changed');
 assert.deepEqual([...proof.changedFiles].sort(),changed);
 assert.ok(resolve(proof.rebuiltArtifact).startsWith(ROOT+'/results/'));
 assert.equal(hash(proof.rebuiltArtifact),bundle,'preserved rebuilt bytes differ from the native-tested candidate');
 return{mode:'identical-runtime-rebuild',candidateSource:source,buildSha256:bundle,rebuiltSource:proof.rebuiltSource,changedFiles:changed,proofSha256:hash(proofFile)};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const arg=k=>{const i=process.argv.indexOf(k);return i<0?undefined:process.argv[i+1]};
 console.log(JSON.stringify(checkBuildSource(arg('--build'),arg('--proof'))));
}
