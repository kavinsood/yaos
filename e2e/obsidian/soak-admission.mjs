// Admission to randomized testing is separate from final release qualification.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,relative,sep} from 'node:path';

export const ESSENTIAL_SOAK_CHECKS = ['native-gate','folder-proof','initial-proof','concurrent-proof',
 'reload-proof','drawing-proof','tab-close','safety','offline','key-survival','plugin-and-triple',
 'full-prefilters','awake-clock-validation','native-loadgap-proof','rename-binding'];

export function validateSoakAdmission(admission,{buildHash,productSource,harnessTree,root}) {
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
