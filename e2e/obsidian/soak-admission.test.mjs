import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,mkdirSync,symlinkSync} from 'node:fs';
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

function recoveryFixture(t){
 const input=fixture(t),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const put=(name,value)=>{const path=join(input.root,name),text=typeof value==='string'?value:JSON.stringify(value);writeFileSync(path,text);return{path,sha256:hash(text)};};
 const baseline=put('baseline.json',input.admission),archive='full-failure.tar';mkdirSync(join(input.root,'archives'));writeFileSync(join(input.root,'archives',archive),'preserved');
 const preservation=put('preservation.json',{archive,bytes:9,sha256:hash('preserved'),githubDigestVerified:true,physicalStateAndRawEvidenceMatched:true});
 const classification=put('classification.json',{category:'harness',productUnchanged:true,reason:'Recorded diagnostic missed its guarded window',backupProof:preservation.path});
 const sourceRoot=join(input.root,'source');mkdirSync(join(sourceRoot,'e2e/obsidian'),{recursive:true});
 const modulePath=join(sourceRoot,'e2e/obsidian/entry.mjs');writeFileSync(modulePath,'export const input = 1;');
 const module={path:modulePath,sha256:hash('export const input = 1;')};
 const proof=put('native-validator.json',{violations:0});
 const postStop=put('stopped.json',{devices:{a:{files:50,matchesModel:true},b:{files:50,matchesModel:true}}});
 const harnessSnapshot=put('snapshot.json',{files:{'entry.mjs':module.sha256}});
 const target={schema:1,native:true,passed:true,violations:0,buildSha256:input.buildHash,productSource:input.productSource,entries:[modulePath],modules:[module],cases:['1.14.5','1.15.0'].map(version=>({version,proof,postStop,harnessSnapshot,
  recording:put('recording-'+version+'.json',{recordingQualityGreen:true,sessionPassed:true,metadata:{buildSha256:input.buildHash,version},network:[{complete:true},{complete:true}]}),
 }))};
 const targetedNative=put('targeted.json',target);
 const admission={schema:1,mode:'soak-first-recovery',buildSha256:input.buildHash,productSource:input.productSource,harnessTree:'current-harness',baseline,classification,preservation,targetedNative,deferredCheckIds:[...ESSENTIAL_SOAK_CHECKS],deferredReasons:Object.fromEntries(ESSENTIAL_SOAK_CHECKS.map(id=>[id,'Conservatively deferred until full post-soak qualification']))};
 return{...input,harnessTree:'current-harness',sourceRoot,admission,put,target,module};
}
test('harness recovery admits current scoped native proof while keeping all baseline checks historical and deferred',t=>{
 const input=recoveryFixture(t);
 assert.deepEqual(validateSoakStart(input),{mode:'soak-first-recovery',qualificationPending:true});
 assert.notEqual(input.harnessTree,JSON.parse(readFileSync(input.admission.baseline.path,'utf8')).harnessTree);
});
test('fast recovery rejects unknown/integrity classifications and product changes',t=>{
 for(const category of ['unknown','integrity']){
  const input=recoveryFixture(t);input.admission.classification=input.put('classification.json',{category,productUnchanged:true,reason:'cause',backupProof:input.admission.preservation.path});
  assert.throws(()=>validateSoakStart(input),/classified harness/);
 }
 const input=recoveryFixture(t);input.admission.buildSha256='another-build';assert.throws(()=>validateSoakStart(input),/another build/);
 input.admission.buildSha256=input.buildHash;input.admission.classification=input.put('classification.json',{category:'harness',productUnchanged:false,reason:'cause',backupProof:input.admission.preservation.path});
 assert.throws(()=>validateSoakStart(input),/unchanged product/);
});
test('fast recovery cannot omit deferred checks or replace verified physical preservation',t=>{
 const input=recoveryFixture(t);input.admission.deferredCheckIds.pop();assert.throws(()=>validateSoakStart(input),/explicitly deferred/);
 input.admission.deferredCheckIds=[...ESSENTIAL_SOAK_CHECKS];writeFileSync(join(input.root,'archives/full-failure.tar'),'different');
 assert.throws(()=>validateSoakStart(input),/preserved archive changed/);
});
test('fast recovery validates executed module hashes and current dependency closure',t=>{
 const input=recoveryFixture(t);input.target.modules[0].sha256='0'.repeat(64);input.admission.targetedNative=input.put('targeted.json',input.target);
 assert.throws(()=>validateSoakStart(input),/evidence changed/);
 input.target.modules[0]=input.module;input.target.modules[0].sha256=createHash('sha256').update('export const input = 1;').digest('hex');
 input.target.cases[0].harnessSnapshot=input.put('other-snapshot.json',{files:{'entry.mjs':'f'.repeat(64)}});input.admission.targetedNative=input.put('targeted.json',input.target);
 assert.throws(()=>validateSoakStart(input),/executed another module/);
});
test('fast recovery rejects failed recording or independent stopped models',t=>{
 for(const fault of ['recording','postStop']){
  const input=recoveryFixture(t);
  input.target.cases[0][fault]=input.put('bad-'+fault+'.json',fault==='recording'?{recordingQualityGreen:true,sessionPassed:false}:{devices:{a:{files:50,matchesModel:false},b:{files:50,matchesModel:true}}});
  input.admission.targetedNative=input.put('targeted.json',input.target);assert.throws(()=>validateSoakStart(input));
 }
});
test('recovery cannot relabel one pinned native recording as both versions',t=>{
 const input=recoveryFixture(t);input.target.cases[1].recording=input.target.cases[0].recording;
 input.admission.targetedNative=input.put('targeted.json',input.target);
 assert.throws(()=>validateSoakStart(input),/another pinned version/);
});
