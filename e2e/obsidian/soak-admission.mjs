// Admission to randomized testing is separate from final release qualification.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {closeSync,openSync,readFileSync,readSync,realpathSync,statSync} from 'node:fs';
import {isAbsolute,join,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {moduleInputs} from './checkpoint.mjs';

export const ESSENTIAL_SOAK_CHECKS = ['native-gate','folder-proof','initial-proof','concurrent-proof',
 'reload-proof','drawing-proof','tab-close','safety','offline','key-survival','plugin-and-triple',
 'full-prefilters','awake-clock-validation','native-loadgap-proof','rename-binding'];

export function validateSoakAdmission(admission,context) {
 const {buildHash,productSource,harnessTree,root}=context;
 if(admission?.mode==='soak-first-recovery')return validateRecoveryAdmission(admission,context);
 assert.equal(admission?.schema,1,'unsupported soak admission');
 assert.equal(admission.mode,'soak-first');
 assert.equal(admission.essentialChecksPassed,true);
 assert.equal(admission.buildSha256,buildHash,'admission belongs to another build');
 assert.equal(admission.productSource,productSource,'admission belongs to another product source');
 assert.equal(admission.harnessTree,harnessTree,'admission belongs to another harness');
 assert.equal(admission.ownerAuthorization?.date,'2026-11-12');
 assert.equal(admission.ownerAuthorization?.instruction,'Agreed.');
 assert.equal(admission.realSuiteGreen,undefined,'admission must not impersonate full qualification');
 assert.ok(Array.isArray(admission.proofs)&&admission.proofs.length>0,'essential evidence is required');
 const checks=new Set(),buildChecks=new Set();const paths=new Set();const base=realpathSync(root);
 for(const proof of admission.proofs) {
  assert.ok(ESSENTIAL_SOAK_CHECKS.includes(proof.check),'unexpected essential check');
  assert.ok(isAbsolute(proof.path),'evidence requires absolute paths');
  const path=realpathSync(proof.path),rel=relative(base,path);
  assert.ok(rel&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel),'evidence outside bench');
  assert.ok(!paths.has(path),'duplicate essential evidence');paths.add(path);
  assert.match(proof.sha256,/^[a-f0-9]{64}$/);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),proof.sha256,'essential evidence changed: '+proof.path);
  if(proof.kind==='status') {
   assert.equal(readFileSync(path,'utf8').trim(),'exit 0','essential check has not passed');
   checks.add(proof.check);
  } else {
   assert.equal(proof.kind,'evidence');
   if(proof.buildBinding) {
    assert.ok(['sha256-file','json-buildSha256'].includes(proof.buildBinding),'unsupported build binding');
    const text=readFileSync(path,'utf8');
    const candidate=proof.buildBinding==='sha256-file'?text.trim().split(/\s+/)[0]:JSON.parse(text).buildSha256;
    assert.equal(candidate,buildHash,'essential check used another build: '+proof.check);
    buildChecks.add(proof.check);
   }
  }
 }
 assert.deepEqual([...checks].sort(),[...ESSENTIAL_SOAK_CHECKS].sort(),'all essential checks must pass before soak');
 assert.deepEqual([...buildChecks].sort(),[...ESSENTIAL_SOAK_CHECKS].sort(),'build-bound evidence required for every essential check');
 return {mode:'soak-first',qualificationPending:true};
}

function localPath(path,root){
 assert.ok(isAbsolute(path),'evidence requires absolute paths');
 const actual=realpathSync(path),rel=relative(realpathSync(root),actual);
 assert.ok(rel&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel),'evidence outside permitted root');
 assert.ok(statSync(actual).isFile(),'evidence must be a file');return actual;
}
function digestFile(path){
 const fd=openSync(path,'r'),buffer=Buffer.alloc(1024*1024),hash=createHash('sha256');
 try{for(let n;(n=readSync(fd,buffer,0,buffer.length,null))>0;)hash.update(buffer.subarray(0,n));}
 finally{closeSync(fd);}return hash.digest('hex');
}
function evidence(ref,root){
 assert.ok(ref&&typeof ref.path==='string','evidence reference missing');assert.match(ref.sha256??'',/^[a-f0-9]{64}$/);
 const path=localPath(ref.path,root);assert.equal(digestFile(path),ref.sha256,'recovery evidence changed: '+ref.path);return path;
}
const jsonEvidence=(ref,root)=>JSON.parse(readFileSync(evidence(ref,root),'utf8'));
function validateRecoveryAdmission(admission,{buildHash,productSource,harnessTree,root,sourceRoot=fileURLToPath(new URL('../..',import.meta.url))}){
 assert.equal(admission.schema,1);assert.equal(admission.buildSha256,buildHash,'recovery belongs to another build');
 assert.equal(admission.productSource,productSource,'recovery belongs to another product source');
 assert.equal(admission.harnessTree,harnessTree,'recovery belongs to another harness');
 assert.equal(admission.realSuiteGreen,undefined,'recovery must not impersonate full qualification');
 // Baseline checks remain historical evidence. They are not relabelled current.
 const baseline=jsonEvidence(admission.baseline,root);assert.equal(baseline.mode,'soak-first','recovery baseline must be an original standard admission');
 validateSoakAdmission(baseline,{buildHash,productSource,harnessTree:baseline.harnessTree,root});
 const classification=jsonEvidence(admission.classification,root);
 assert.equal(classification.category,'harness','only classified harness failures admit fast recovery');
 assert.equal(classification.productUnchanged,true,'recovery requires an unchanged product');
 assert.ok(typeof classification.reason==='string'&&classification.reason.trim(),'classified cause required');
 const preserved=jsonEvidence(admission.preservation,root);
 assert.equal(preserved.githubDigestVerified,true,'private failure backup must be verified');
 assert.equal(preserved.physicalStateAndRawEvidenceMatched,true,'full physical failure state must be preserved');
 assert.ok(typeof preserved.archive==='string'&&!preserved.archive.includes('/')&&!preserved.archive.includes('\\'),'invalid preserved archive');
 assert.match(preserved.sha256??'',/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(preserved.bytes)&&preserved.bytes>0);
 const archive=localPath(join(root,'archives',preserved.archive),root);
 assert.equal(statSync(archive).size,preserved.bytes,'preserved archive size changed');assert.equal(digestFile(archive),preserved.sha256,'preserved archive changed');
 assert.equal(realpathSync(classification.backupProof),realpathSync(admission.preservation.path),'classification names another preservation receipt');
 // Conservatively defer all essential checks. There is no unchecked omission
 // of a potentially affected check and no new credit for historical results.
 assert.ok(Array.isArray(admission.deferredCheckIds));assert.equal(new Set(admission.deferredCheckIds).size,admission.deferredCheckIds.length);
 assert.deepEqual([...admission.deferredCheckIds].sort(),[...ESSENTIAL_SOAK_CHECKS].sort(),'all essential checks must be explicitly deferred');
 for(const id of admission.deferredCheckIds)assert.ok(typeof admission.deferredReasons?.[id]==='string'&&admission.deferredReasons[id].trim(),'deferred check reason missing: '+id);
 const target=jsonEvidence(admission.targetedNative,root);
 assert.equal(target.schema,1);assert.equal(target.native,true);assert.equal(target.passed,true);assert.equal(target.violations,0);
 assert.equal(target.buildSha256,buildHash,'targeted proof used another build');assert.equal(target.productSource,productSource);
 assert.ok(Array.isArray(target.entries)&&target.entries.length>0,'targeted native entry inputs required');
 const entries=target.entries.map(path=>localPath(path,sourceRoot));
 assert.ok(Array.isArray(target.modules)&&target.modules.length>0,'targeted scoped module hashes required');
 const modules=new Map();for(const ref of target.modules){const path=evidence(ref,sourceRoot);assert.ok(!modules.has(path),'duplicate targeted module');modules.set(path,ref.sha256);}
 assert.deepEqual([...modules.keys()].sort(),moduleInputs(entries).map(path=>realpathSync(path)).sort(),'targeted module dependency closure differs');
 assert.ok(Array.isArray(target.cases));assert.deepEqual(target.cases.map(c=>c.version).sort(),['1.14.5','1.15.0'],'both pinned native versions required');
 for(const c of target.cases){
  const proof=jsonEvidence(c.proof,root);assert.equal(proof.violations,0,'targeted native validator failed');
  const recording=jsonEvidence(c.recording,root);assert.equal(recording.recordingQualityGreen,true);assert.equal(recording.sessionPassed,true);
  assert.equal(recording.metadata?.buildSha256,buildHash,'targeted recording used another build');
  assert.equal(recording.metadata?.version,c.version,'targeted recording used another pinned version');
  assert.ok(Array.isArray(recording.network)&&recording.network.length>=2&&recording.network.every(n=>n.complete&&!n.truncatedTail&&(n.uncertainEnqueues??[]).length===0),'targeted recording network capture incomplete');
  const stopped=jsonEvidence(c.postStop,root),devices=stopped.devices??stopped;
  assert.ok(Object.keys(devices).length>=2&&Object.values(devices).every(d=>d.matchesModel===true&&d.files>0),'independent stopped model required');
  const snapshot=jsonEvidence(c.harnessSnapshot,root);
  for(const[path,sha]of modules){
   const rel=relative(join(sourceRoot,'e2e/obsidian'),path);
   assert.ok(rel&&!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel),'native module outside captured harness');
   assert.equal(snapshot.files?.[rel.split(sep).join('/')],sha,'targeted proof executed another module: '+rel);
  }
 }
 return{mode:'soak-first-recovery',qualificationPending:true};
}

export function validateSoakStart({validation,hours,preflight,admission,...context}) {
 assert.ok(!(preflight&&admission),'choose complete-suite preflight or soak-first admission');
 if(validation) {
  assert.ok(!admission,'validation runs cannot use release admission');
  return {mode:'validation',qualificationPending:false};
 }
 assert.ok(hours>=24,'release gate requires at least 24 actual random-session hours');
 if(admission)return validateSoakAdmission(admission,context);
 assert.ok(preflight?.realSuiteGreen===true&&preflight.buildSha256===context.buildHash&&preflight.proofs?.length>0,
  'a passing real-suite preflight or authorized soak-first admission for this exact build is required');
 return {mode:'suite-first',qualificationPending:false};
}
