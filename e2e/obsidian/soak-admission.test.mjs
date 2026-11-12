import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,writeFileSync,rmSync,mkdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ESSENTIAL_SOAK_CHECKS,validateSoakStart} from './soak-admission.mjs';

function fixture(t) {
 const root=mkdtempSync(join(tmpdir(),'yaos-soak-admission-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const hash=text=>createHash('sha256').update(text).digest('hex');
 const context={validation:false,hours:24,buildHash:hash('build'),productSource:'product',harnessTree:'harness',root};
 const proofs=ESSENTIAL_SOAK_CHECKS.flatMap(check=>{
  const path=join(root,check);writeFileSync(path,'exit 0\n');
  const evidence=path+'.json',text=JSON.stringify({buildSha256:context.buildHash});writeFileSync(evidence,text);
  return [{check,path,sha256:hash('exit 0\n'),kind:'status'},
   {check,path:evidence,sha256:hash(text),kind:'evidence',buildBinding:'json-buildSha256'}];
 });
 const admission={schema:1,mode:'soak-first',essentialChecksPassed:true,buildSha256:context.buildHash,
  productSource:context.productSource,harnessTree:context.harnessTree,ownerAuthorization:{date:'2026-11-12',instruction:'Agreed.'},proofs};
 return {...context,admission};
}
test('soak-first admission retains pending full qualification; suite-first and validation remain distinct',t=>{
 const input=fixture(t);assert.deepEqual(validateSoakStart(input),{mode:'soak-first',qualificationPending:true});
 assert.deepEqual(validateSoakStart({...input,admission:null,preflight:{realSuiteGreen:true,buildSha256:input.buildHash,proofs:[{}]}}),{mode:'suite-first',qualificationPending:false});
 assert.deepEqual(validateSoakStart({...input,validation:true,hours:0.1,admission:null}),{mode:'validation',qualificationPending:false});
});
test('release cannot start without evidence, under 24 hours, or through a validation/admission combination',t=>{
 const input=fixture(t);
 assert.throws(()=>validateSoakStart({...input,admission:null}),/preflight or authorized/);
 assert.throws(()=>validateSoakStart({...input,hours:23.99}),/24 actual/);
 assert.throws(()=>validateSoakStart({...input,validation:true}),/cannot use release/);
 assert.throws(()=>validateSoakStart({...input,preflight:{}}),/choose/);
});
test('missing essential checks, changed build/source/harness and fabricated qualification are rejected',t=>{
 const input=fixture(t);
 for(const field of ['buildSha256','productSource','harnessTree']) {
  assert.throws(()=>validateSoakStart({...input,admission:{...input.admission,[field]:'changed'}}),/another/);
 }
 assert.throws(()=>validateSoakStart({...input,admission:{...input.admission,proofs:input.admission.proofs.slice(1)}}),/all essential/);
 assert.throws(()=>validateSoakStart({...input,admission:{...input.admission,realSuiteGreen:true}}),/impersonate/);
 assert.throws(()=>validateSoakStart({...input,admission:{...input.admission,ownerAuthorization:null}}));
});
test('failed status and modified evidence cannot retain admission credit',t=>{
 const input=fixture(t),proof=input.admission.proofs[0];
 writeFileSync(proof.path,'exit 1\n');assert.throws(()=>validateSoakStart(input),/evidence changed/);
 proof.sha256=createHash('sha256').update('exit 1\n').digest('hex');
 assert.throws(()=>validateSoakStart(input),/has not passed/);
});
test('status-only checks and authenticated evidence for another candidate cannot admit a release soak',t=>{
 const input=fixture(t);
 assert.throws(()=>validateSoakStart({...input,admission:{...input.admission,proofs:input.admission.proofs.filter(p=>p.kind==='status')}}),/build-bound evidence/);
 const proof=input.admission.proofs.find(p=>p.kind==='evidence');const text=JSON.stringify({buildSha256:'wrong'});
 writeFileSync(proof.path,text);proof.sha256=createHash('sha256').update(text).digest('hex');
 assert.throws(()=>validateSoakStart(input),/used another build/);
});
test('symlink escape and duplicate evidence cannot satisfy essential checks',t=>{
 const input=fixture(t);const outside=mkdtempSync(join(tmpdir(),'yaos-outside-'));t.after(()=>rmSync(outside,{recursive:true,force:true}));
 const external=join(outside,'status');writeFileSync(external,'exit 0\n');mkdirSync(join(input.root,'links'));symlinkSync(external,join(input.root,'links/status'));
 const proof=input.admission.proofs[0];const original=proof.path;proof.path=join(input.root,'links/status');
 assert.throws(()=>validateSoakStart(input),/outside bench/);proof.path=original;
 input.admission.proofs.push({...proof});assert.throws(()=>validateSoakStart(input),/duplicate/);
});
