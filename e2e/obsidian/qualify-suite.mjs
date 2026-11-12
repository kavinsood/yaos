// Read-only qualification of the complete post-drawing suite. Never accepts a partial queue.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {checkBuildSource} from './check-build-source.mjs';
import {checkStoppedDevices} from './stopped-oracle.mjs';
import {assertNoSuspend} from './linux-awake.mjs';
const arg=(key,fallback)=>{const i=process.argv.indexOf(key);return i<0?fallback:process.argv[i+1]};
const build=resolve(arg('--build','')),out=resolve(arg('--out',''));
const campaignFile=arg('--campaign'),campaign=campaignFile?JSON.parse(readFileSync(campaignFile,'utf8')):null;
const resultDir=name=>{assert.match(name,/^[a-z0-9][a-z0-9-]*$/);return join(ROOT,'results',name)};
if(campaign){
 assert.equal(campaign.schema,1);assert.match(campaign.name,/^[a-z0-9-]+$/);
 assert.deepEqual(Object.keys(campaign.phases).sort(),['native-gate','tab-close','safety','offline','key-survival','plugin-and-triple','full-prefilters','switch-matrix','edit-matrix','fileops-matrix'].sort());
}
const iteration=arg('--iteration',campaign?.iteration??'2'),date=arg('--date',campaign?.date??'20261105');
assert.match(iteration,/^[1-9]\d*$/);assert.match(date,/^\d{8}$/);
const drawingProof=arg('--drawing-proof',campaign?resultDir(campaign.drawingProof):undefined),reloadProof=arg('--reload-proof',campaign?resultDir(campaign.reloadProof):undefined);
const sourceProof=arg('--source-proof',campaign?.sourceProof?join(resultDir(campaign.sourceProof.dir),campaign.sourceProof.file):undefined);
if(campaign?.sourceProof)assert.match(campaign.sourceProof.file,/^[a-z0-9-]+\.json$/);
assert.ok(drawingProof&&reloadProof,'explicit drawing and reload integrity proofs required');
for(const dir of[drawingProof,reloadProof])assert.ok(resolve(dir).startsWith(ROOT+'/results/'));
assert.ok(build.startsWith(ROOT+'/builds/')&&out.startsWith(ROOT+'/results/'),'isolated build and result paths required');
assert.ok(!existsSync(out),'qualification output must be fresh');
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const buildHash=hash(join(build,'main.js')),source=readFileSync(join(build,'source'),'utf8').trim();
if(campaign)assert.equal(campaign.buildSha256,buildHash,'campaign belongs to a different exact bundle');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const sourceCheck=checkBuildSource(build,sourceProof);
git('diff','--exit-code','HEAD','--','src','e2e/obsidian','scripts','package.json','package-lock.json');
git('merge-base','--is-ancestor','HEAD','@{upstream}');
const proofs=[];let stoppedDeviceChecks=0,nativeLoadingDeviceChecks=0,initialSaveDeviceChecks=0,saveReadDeviceChecks=0,explorerDeviceChecks=0,rootCommandDeviceChecks=0,editorFocusDeviceChecks=0,externalMergeDeviceChecks=0,folderWatcherDeviceChecks=0;
if(campaignFile)proofs.push({path:resolve(campaignFile),sha256:hash(campaignFile)});
if(sourceProof)proofs.push({path:resolve(sourceProof),sha256:hash(sourceProof)});
const json=file=>{const value=JSON.parse(readFileSync(file,'utf8'));proofs.push({path:file,sha256:hash(file)});return value};
const versions=['1.14.5','1.15.0'];
const uninterrupted=(a,b)=>{assert.ok(a&&b&&Number.isSafeInteger(a.suspendCount)&&a.suspendCount>=0&&Number.isSafeInteger(b.suspendCount)&&b.suspendCount>=0,'valid kernel suspend counters required');return assertNoSuspend(a,b)};
assert.ok(campaign?.renameBindingProof,'explicit native large-note rename/rebind proof required');
{
 const dir=resultDir(campaign.renameBindingProof),q=json(join(dir,'confirmation.json'));
 assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'exit 0');
 assert.equal(q.renameBindingGreen,true);assert.equal(q.buildSha256,buildHash);assert.equal(q.productSource,source);
 assert.equal(q.violations,0);uninterrupted(q.awakeBaseline,q.awakeEnd);
 assert.deepEqual(q.cases.map(c=>c.version).sort(),[...versions].sort());
 for(const c of q.cases){
  assert.match(c.label,/^[a-z][a-z0-9-]*$/);
  const report=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-rename-binding.mjs',join(dir,c.version),c.proof.negative],{encoding:'utf8'}));
  assert.deepEqual(report,json(join(dir,c.version+'-proof.json')));assert.deepEqual(report,c.proof);
  assert.equal(report.buildSha256,buildHash);assert.equal(report.native,true);assert.equal(report.passed,true);assert.equal(report.violations,0);
 }
}
assert.ok(campaign?.initialSaveProof,'explicit native initial-save integrity proof required');
{
 const dir=resultDir(campaign.initialSaveProof),q=json(join(dir,'confirmation.json'));
 assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'exit 0');assert.equal(q.initialSaveIntegrityGreen,true);assert.equal(q.buildSha256,buildHash);assert.equal(q.productSource,source);
 assert.equal(q.cases,12);assert.equal(q.postStopDeviceChecks,4);assert.ok(q.riskyWindows>=12);assert.equal(q.violations,0);uninterrupted(q.awakeBaseline,q.awakeEnd);
 assert.deepEqual(Object.keys(q.modules).sort(),['first-save-trace.mjs','first-save-trace.test.mjs','check-initial-save.mjs','exp-edit.mjs','edit-matrix.mjs'].sort());
 for(const [file,sha]of Object.entries(q.modules))assert.equal(sha,hash('e2e/obsidian/'+file),'initial-save proof uses a different native harness');
 const unit=join(dir,'oracle-unit.log');assert.equal(hash(unit),q.unitLogSha256);assert.equal(q.traceTestsPassed,3);assert.match(readFileSync(unit,'utf8'),/ℹ pass 3\b/);assert.match(readFileSync(unit,'utf8'),/ℹ fail 0\b/);proofs.push({path:unit,sha256:hash(unit)});
 assert.ok(resolve(q.negative).startsWith(ROOT+'/results/'));assert.notEqual(q.negativeBuildSha256,buildHash);assert.equal(q.negativeBuildSha256,readFileSync(join(q.negative,'build.sha256'),'utf8').split(/\s/)[0]);
 assert.deepEqual(q.versions.map(v=>v.version).sort(),[...versions].sort());
 for(const version of versions){
  const report=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-initial-save.mjs',join(dir,version),q.negative,'--build',build,'--cases','6'],{encoding:'utf8'}));
  assert.deepEqual(report,json(join(dir,version+'-proof.json')));assert.deepEqual(report,q.versions.find(v=>v.version===version));initialSaveDeviceChecks+=Object.keys(report.postStopDevices).length;json(join(dir,version,'post-stop-initial-save.json'));
 }
 assert.equal(initialSaveDeviceChecks,4);
}
assert.ok(campaign?.saveReadProof,'explicit native queued-save integrity proof required');
{
 const dir=resultDir(campaign.saveReadProof),q=json(join(dir,'save-read-confirmation.json'));
 assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'exit 0');assert.equal(q.saveReadIntegrityGreen,true);assert.equal(q.buildSha256,buildHash);assert.equal(q.productSource,source);
 assert.equal(q.cases,4);assert.equal(q.postStopDeviceChecks,4);assert.equal(q.violations,0);uninterrupted(q.awakeBaseline,q.awakeEnd);
 assert.deepEqual(Object.keys(q.modules).sort(),['save-read-trace.mjs','save-read-trace.test.mjs','check-save-read.mjs','exp-edit.mjs','edit-matrix.mjs'].sort());
 for(const[file,sha]of Object.entries(q.modules))assert.equal(sha,hash('e2e/obsidian/'+file),'queued-save proof uses a different native harness');
 const unit=join(dir,'save-read-unit.log');assert.equal(hash(unit),q.unitLogSha256);assert.equal(q.traceTestsPassed,3);assert.match(readFileSync(unit,'utf8'),/ℹ pass 3\b/);assert.match(readFileSync(unit,'utf8'),/ℹ fail 0\b/);proofs.push({path:unit,sha256:hash(unit)});
 assert.ok(resolve(q.negative).startsWith(ROOT+'/results/'));assert.notEqual(q.negativeBuildSha256,buildHash);assert.equal(q.negativeBuildSha256,readFileSync(join(q.negative,'build.sha256'),'utf8').split(/\s/)[0]);
 assert.deepEqual(q.versions.map(v=>v.version).sort(),[...versions].sort());
 for(const version of versions){
  const report=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-save-read.mjs',join(dir,version),q.negative,'--build',build,'--cases','2'],{encoding:'utf8'}));
  assert.deepEqual(report,json(join(dir,version+'-save-read-proof.json')));assert.deepEqual(report,q.versions.find(v=>v.version===version));saveReadDeviceChecks+=Object.keys(report.postStopDevices).length;json(join(dir,version,'post-stop-save-read.json'));
 }
 assert.equal(saveReadDeviceChecks,4);
}
if(campaign?.awakeClockProof){
 const dir=resultDir(campaign.awakeClockProof),q=json(join(dir,'clock-proof.json'));
 assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'exit 0');assert.equal(q.schema,1);assert.equal(q.awakeClockGreen,true);assert.equal(q.buildSha256,buildHash);
 assert.equal(q.clockModuleSha256,hash('e2e/obsidian/linux-awake.mjs'));assert.equal(q.experimentSha256,hash('e2e/obsidian/exp-fileops.mjs'));assert.equal(q.supervisorSha256,hash('e2e/obsidian/soak.mjs'));assert.equal(q.testsSha256,hash('e2e/obsidian/linux-awake.test.mjs'));
 git('merge-base','--is-ancestor',q.source,'HEAD');const unit=join(resultDir(q.unitDir),'unit.log');assert.equal(hash(unit),q.unitLogSha256);assert.match(readFileSync(unit,'utf8'),/ℹ pass 3\b/);assert.match(readFileSync(unit,'utf8'),/ℹ fail 0\b/);proofs.push({path:unit,sha256:hash(unit)});
 const r=json(join(dir,'soak/summary.json'));assert.equal(r.status,'passed');assert.equal(r.validation,true);assert.equal(r.qualifies24h,false);assert.equal(r.clockBasis,'monotonic');assert.equal(r.buildSha256,buildHash);uninterrupted(r.awakeBaseline,r.awakeCurrent);
 assert.equal(r.cases.length,1);assert.ok(r.actualRandomMs>0);const c=r.cases[0];assert.ok(c.backup.sha256&&c.backup.bytes>0);assert.ok(resolve(c.dir).startsWith(ROOT+'/results/'));
 const result=json(join(c.dir,'result.json'));assert.equal(result.clockBasis,'monotonic');assert.equal(result.steps,40);assert.equal(result.harnessError,null);assert.deepEqual(result.violations,[]);assert.equal(result.groups.reduce((n,g)=>n+g.ms,0),r.actualRandomMs);
 const stop=json(join(c.dir,'post-stop-oracle.json'));assert.equal(Object.keys(stop).length,2);assert.ok(Object.values(stop).every(d=>d.matchesModel===true));
}
if(campaign?.nativeLoadingProof){
 const dir=resultDir(campaign.nativeLoadingProof),q=json(join(dir,'confirmation.json'));
 assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'exit 0');
 assert.equal(q.schema,1);assert.equal(q.nativeLoadingGreen,true);assert.equal(q.buildSha256,buildHash);assert.equal(q.candidateSource,source);
 assert.equal(q.oracleModuleSha256,hash('e2e/obsidian/switch-sample.mjs'));assert.equal(q.experimentSha256,hash('e2e/obsidian/exp-switch.mjs'));assert.equal(q.oracleTestsSha256,hash('e2e/obsidian/oracle.test.mjs'));
 const amendment=json(join(dir,'final-sample-amendment.json'));
 assert.equal(amendment.violations,0);assert.equal(amendment.originalNativeCompletionDelayMs,6);assert.ok(amendment.freshLateNativePendingSamples>0);assert.equal(amendment.postStopDeviceChecks,4);
 assert.equal(amendment.classifierSha256,hash('e2e/obsidian/switch-observation.mjs'));
 const amendmentUnit=join(dir,'final-sample-oracle.log');assert.equal(hash(amendmentUnit),amendment.unitLogSha256);assert.match(readFileSync(amendmentUnit,'utf8'),/ℹ pass 40\b/);assert.match(readFileSync(amendmentUnit,'utf8'),/ℹ fail 0\b/);proofs.push({path:amendmentUnit,sha256:hash(amendmentUnit)});
 const failureCase=resolve(ROOT,'results',amendment.failureCase);assert.ok(failureCase.startsWith(ROOT+'/results/'));const failed=json(join(failureCase,'result.json')),failedTrace=json(join(failureCase,'trace.json'));assert.equal(failed.problems.length,1);assert.equal(failed.problems[0].kind,'editor-shows-wrong-text');assert.deepEqual(json(join(failureCase,'disk-diff.json')),[]);
 const sample=failedTrace.find(e=>e.kind==='sample'&&e.i===failed.problems[0].i&&e.at===150);assert.equal(sample.nativePending.previousPath,failed.problems[0].editorIsOrigOf);const loaded=failedTrace.find(e=>e.kind==='setViewData'&&e.leaf===sample.leaf&&e.t>sample.t);assert.equal(loaded.t-sample.t,amendment.originalNativeCompletionDelayMs);
 const historical=join(failureCase,'harness/exp-switch.mjs');assert.equal(hash(historical),q.retainedControlExperimentSha256);
 const diskBlock=s=>s.slice(s.indexOf('const checkDisk ='),s.indexOf('const N ='));assert.equal(diskBlock(readFileSync(historical,'utf8')),diskBlock(readFileSync('e2e/obsidian/exp-switch.mjs','utf8')),'physical corruption oracle must remain unchanged');proofs.push({path:historical,sha256:hash(historical)});
 git('merge-base','--is-ancestor',q.oracleSource,'HEAD');
 const unit=join(resultDir(q.oracleDir),'oracle.log');assert.equal(hash(unit),q.oracleLogSha256);assert.equal(q.oracleTestsPassed,13);
 assert.match(readFileSync(unit,'utf8'),/ℹ pass 13\b/);assert.match(readFileSync(unit,'utf8'),/ℹ fail 0\b/);proofs.push({path:unit,sha256:hash(unit)});
 const vanilla=json(join(resultDir(q.vanillaDir),'native/result.json'));assert.equal(vanilla.vanillaControl,true);assert.equal(vanilla.hook,'no yaos runtime');assert.deepEqual(vanilla.problems,[]);
 assert.ok(vanilla.nativePendingSamples.length>0);assert.equal(vanilla.nativePendingSamples.length,q.vanillaPendingSamples);assert.equal(vanilla.trace.nativePendingSamples,q.vanillaPendingSamples);
 const vanillaStopped=json(join(resultDir(q.vanillaDir),'post-stop-confirmation.json'));assert.ok(Object.values(vanillaStopped.devices).every(d=>d.matchesModel===true));
 const mutation=resultDir(q.mutationDir),negative=json(join(mutation,'confirmation.json'));assert.equal(negative.mutationCaught,true);assert.ok(negative.prematureOpens>0);assert.notEqual(q.mutationBuildSha256,buildHash);
 assert.match(q.mutationCase,/^[a-z0-9-]+$/);const bad=json(join(mutation,q.mutationCase,'summary.json'));assert.equal(bad.length,1);assert.ok(bad[0].openDocsInTheGap>0&&bad[0].kinds.includes('attach-wrong-text'));
 assert.ok(resolve(bad[0].dir).startsWith(ROOT+'/results/'));const diff=json(join(bad[0].dir,'disk-diff.json'));assert.ok(diff.some(d=>d.kind==='emptied'||(d.diskIsOrigOf&&d.diskIsOrigOf!==d.path&&!d.diskIsOrigOf.startsWith('<'))),'amended oracle must still catch physical corruption');
 assert.deepEqual(q.cases.map(c=>c.version).sort(),[...versions].sort());
 for(const c of q.cases){
  assert.match(campaign.nativeLoadingPrefix,/^[a-z][a-z0-9-]+$/);const expectedLabel=campaign.nativeLoadingPrefix+'-'+c.version.replaceAll('.','')+'-v1';assert.equal(c.label,expectedLabel);assert.equal(c.path,c.version+'/'+c.label+'-v1-h2000000');const at=join(dir,c.path),rows=json(join(at,'summary.json'));
  assert.equal(rows.length,1);assert.equal(rows[0].problems,0);assert.equal(rows[0].openDocsInTheGap,0);assert.ok(rows[0].loadsWithAnEventInTheGap>0);
  const cold=json(join(at,'cold-confirmation.json'));assert.equal(cold.buildSha256,buildHash);assert.equal(Object.keys(cold.devices).length,2);assert.ok(Object.values(cold.devices).every(d=>d.matchesModel===true&&d.installedBundleSha256===buildHash));
  const sampled=json(join(rows[0].dir,'result.json')),captured=json(join(rows[0].dir,'harness-snapshot.json'));assert.equal(sampled.settledEditor,true);assert.equal(captured.files['exp-switch.mjs'],q.experimentSha256);assert.equal(captured.files['switch-observation.mjs'],amendment.classifierSha256);
  const stop=join(at,'qualification-post-stop.json');nativeLoadingDeviceChecks+=Object.keys(checkStoppedDevices([c.label+'-a',c.label+'-b'],join(rows[0].dir,'expected-files.json'),stop)).length;json(stop);
 }
 assert.equal(nativeLoadingDeviceChecks,4);assert.equal(q.postStopDeviceChecks,4);assert.equal(q.violations,0);
}
function phase(name){
 const dir=campaign?resultDir(campaign.phases[name].dir):join(ROOT,'results','post-drawing-'+name+'-'+date+'-v'+iteration);
 assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'exit 0','incomplete phase: '+name);
 assert.equal(readFileSync(join(dir,'product-source'),'utf8').trim(),source,'different candidate in '+name);
 assert.equal(readFileSync(join(dir,'build.sha256'),'utf8').trim().split(/\s+/)[0],buildHash);
 if(campaign?.awakeClockProof&&['switch-matrix','edit-matrix','fileops-matrix'].includes(name)){
  const before=json(join(dir,'awake-start.json')),after=json(join(dir,'awake-end.json'));uninterrupted(before,after);assert.ok(before.inhibitorPid>0&&after.inhibitorPid>0);
 }
 return dir;
}
function label(name,key,fallback){const value=campaign?.phases[name]?.labels?.[key]??fallback;assert.match(value,/^[a-z][a-z0-9-]*$/);return value}
function fileops(file,steps,devices=2){
 const r=json(file);assert.equal(r.harnessError,null);assert.deepEqual(r.violations,[]);assert.equal(r.steps,steps);
 assert.equal(Object.keys(r.trace).length,devices);
 for(const t of Object.values(r.trace))assert.equal(t.openDocInGap,0);
 return r;
}
const reload=json(join(reloadProof,'confirmation.json'));
assert.equal(readFileSync(join(reloadProof,'status'),'utf8').trim(),'exit 0');
assert.equal(readFileSync(join(reloadProof,'product-source'),'utf8').trim(),source);
assert.equal(reload.reloadIntegrityGreen,true);assert.equal(reload.buildSha256,buildHash);
assert.equal(reload.cases,12);assert.equal(reload.nativeReloads,12);assert.equal(reload.postShutdownDeviceChecks,30);assert.equal(reload.violations,0);
const reloadRows=json(join(reloadProof,'summary.json'));assert.equal(reloadRows.length,12);
assert.equal(new Set(reloadRows.map(r=>r.label)).size,12);
for(const version of versions)for(const devices of[2,3]){
 const group=reloadRows.filter(r=>r.version===version&&r.devices===devices);assert.equal(group.length,3);
 for(const r of group){assert.equal(r.groups,2);assert.equal(r.completedCheckpoints,1);assert.equal(r.fullInputSurvives,true);assert.equal(r.violations,0)}
}
const draw=resolve(drawingProof);
assert.equal(readFileSync(join(draw,'status'),'utf8').trim(),'exit 0');
assert.equal(readFileSync(join(draw,'product-source'),'utf8').trim(),source);
const drawing=json(join(draw,'confirmation.json'));
assert.equal(drawing.drawingIntegrityGreen,true);assert.equal(drawing.buildSha256,buildHash);
assert.equal(drawing.cases,6);assert.equal(drawing.postShutdownDeviceChecks,12);assert.equal(drawing.violations,0);
const native=phase('native-gate');
const rows=json(join(native,'fast-regressions/summary.json'));
assert.equal(rows.length,38);assert.equal(new Set(rows.map(r=>r.version+'/'+r.case)).size,38);
for(const r of rows){assert.equal(r.status,'passed');assert.equal(r.proof.violations,0)}
for(const version of versions){
 const cases=rows.filter(r=>r.version===version);assert.deepEqual(cases.map(r=>r.case).sort(),['drawing','drawing-conversion','dirty-reload','first-save','save-read','explorer-panel','root-command','editor-focus','external-merge','folder-watchers','first-session','plugin','external','quit','worker','uncommitted','worker-quit-durable','worker-quit-uncommitted','worker-quit-siblings'].sort());
 const sibling=cases.find(r=>r.case==='worker-quit-siblings').proof;assert.equal(sibling.siblingQuitGreen,true);assert.equal(sibling.nativeWorkerFailures,6);assert.equal(sibling.nativeQuitRelaunches,6);assert.equal(sibling.nativeSiblingSplits,2);assert.equal(sibling.negativeControlCaught,true);assert.equal(Object.keys(sibling.postStopDevices).length,2);assert.ok(Object.values(sibling.postStopDevices).every(d=>d.matchesModel===true));
 const siblingReport=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-sibling-quit.mjs',join(native,'fast-regressions',version+'-worker-quit-siblings'),sibling.negative],{encoding:'utf8'}));assert.deepEqual(siblingReport,sibling);
 const explorer=cases.find(r=>r.case==='explorer-panel').proof;assert.equal(explorer.explorerPanelGreen,true);assert.equal(explorer.groups,6);assert.equal(explorer.hiddenExplorerWindows,4);assert.equal(explorer.negativeControlCaught,true);assert.equal(explorer.driverSha256,hash('e2e/obsidian/fileops.mjs'));assert.equal(Object.keys(explorer.postStopDevices).length,2);assert.ok(Object.values(explorer.postStopDevices).every(d=>d.matchesModel===true));
 const explorerDir=join(native,'fast-regressions',version+'-explorer-panel');const explorerReport=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-explorer-panel.mjs',explorerDir,explorer.negative],{encoding:'utf8'}));assert.deepEqual(explorerReport,explorer);explorerDeviceChecks+=Object.keys(explorerReport.postStopDevices).length;json(join(explorerDir,'post-stop-explorer-panel.json'));
 const rootCommand=cases.find(r=>r.case==='root-command').proof;assert.equal(rootCommand.rootCommandGreen,true);assert.equal(rootCommand.groups,8);assert.equal(rootCommand.sidebarDisabledWindows,2);assert.equal(rootCommand.readingModeWindows,1);assert.equal(rootCommand.emptyRootWindows,2);assert.equal(rootCommand.nativeRootSplits,2);assert.equal(rootCommand.buildSha256,buildHash);assert.equal(rootCommand.actionModuleSha256,hash('e2e/obsidian/fileops-actions.mjs'));const rootDir=join(native,'fast-regressions',version+'-root-command');const rootReport=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-root-command.mjs',rootDir,rootCommand.negative],{encoding:'utf8'}));assert.deepEqual(rootReport,rootCommand);rootCommandDeviceChecks+=Object.keys(rootReport.postStopDevices).length;json(join(rootDir,'post-stop-root-command.json'));
 const editorFocus=cases.find(r=>r.case==='editor-focus').proof;assert.equal(editorFocus.editorFocusGreen,true);assert.equal(editorFocus.groups,6);assert.equal(editorFocus.centerLinkWindows,2);assert.equal(editorFocus.nativeEditorFocusActions,5);assert.ok(editorFocus.avoidedCenterLinks>=2);assert.equal(editorFocus.buildSha256,buildHash);assert.equal(editorFocus.actionModuleSha256,hash('e2e/obsidian/fileops-actions.mjs'));const editorDir=join(native,'fast-regressions',version+'-editor-focus');const editorReport=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-editor-focus.mjs',editorDir,editorFocus.negative],{encoding:'utf8'}));assert.deepEqual(editorReport,editorFocus);editorFocusDeviceChecks+=Object.keys(editorReport.postStopDevices).length;json(join(editorDir,'post-stop-editor-focus.json'));
 const externalMerge=cases.find(r=>r.case==='external-merge').proof;assert.equal(externalMerge.externalMergeGreen,true);assert.equal(externalMerge.groups,8);assert.equal(externalMerge.cleanPrefixWindows,1);assert.equal(externalMerge.boundedWholeEditorWindows,1);assert.equal(externalMerge.exactOutsideCopies,2);assert.equal(externalMerge.continuedTypingDevices,2);assert.equal(externalMerge.buildSha256,buildHash);assert.equal(externalMerge.oracleModuleSha256,hash('e2e/obsidian/fileops.mjs'));assert.equal(externalMerge.referenceModuleSha256,hash('e2e/obsidian/external-merge-model.mjs'));const mergeDir=join(native,'fast-regressions',version+'-external-merge');const mergeReport=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-external-merge.mjs',mergeDir,externalMerge.negative,externalMerge.negativeLarge],{encoding:'utf8'}));assert.deepEqual(mergeReport,externalMerge);externalMergeDeviceChecks+=Object.keys(mergeReport.postStopDevices).length;json(join(mergeDir,'post-stop-external-merge.json'));
 const folder=cases.find(r=>r.case==='folder-watchers').proof;assert.equal(folder.folderWatchersGreen,true);assert.equal(folder.groups,6);assert.equal(folder.parentMoves,2);assert.equal(folder.observedDescendantWindows,2);assert.equal(folder.exactOutsideCopies,2);assert.equal(folder.continuedTypingPreserved,true);assert.equal(folder.negativeControlCaught,true);assert.equal(folder.buildSha256,buildHash);const folderDir=join(native,'fast-regressions',version+'-folder-watchers');const folderReport=JSON.parse(execFileSync(process.execPath,['e2e/obsidian/check-folder-watchers.mjs',folderDir,folder.negative],{encoding:'utf8'}));assert.deepEqual(folderReport,folder);folderWatcherDeviceChecks+=Object.keys(folderReport.postStopDevices).length;json(join(folderDir,'post-stop-folder-watchers.json'));
 const proof=cases.find(r=>r.case==='dirty-reload').proof;assert.equal(proof.completedCheckpoints,1);assert.equal(proof.devices,3);assert.equal(proof.fullInputSurvives,true);assert.equal(proof.groups,3);assert.equal(proof.postReloadInputs,1);
 const firstSave=cases.find(r=>r.case==='first-save').proof;assert.equal(firstSave.buildSha256,buildHash);assert.equal(firstSave.cases,6);assert.ok(firstSave.attempts>=6&&firstSave.attempts<=72);assert.equal(firstSave.typedCharacters,firstSave.attempts*8);assert.ok(firstSave.riskyWindows>=6&&firstSave.negativeWindows>0);assert.equal(firstSave.negativeControlCaught,true);assert.equal(Object.keys(firstSave.postStopDevices).length,2);assert.ok(Object.values(firstSave.postStopDevices).every(d=>d.matchesModel===true));
 const saveRead=cases.find(r=>r.case==='save-read').proof;assert.equal(saveRead.buildSha256,buildHash);assert.equal(saveRead.cases,2);assert.ok(saveRead.typedCharacters>=200&&saveRead.nativeWrites>0&&saveRead.negativeDirtyWrites>0);if(version==='1.15.0')assert.ok(saveRead.dirtyWrites>=2);assert.equal(saveRead.negativeControlCaught,true);assert.notEqual(saveRead.negativeBuildSha256,buildHash);assert.equal(Object.keys(saveRead.postStopDevices).length,2);assert.ok(Object.values(saveRead.postStopDevices).every(d=>d.matchesModel===true));
 fileops(join(native,label('native-gate','open','pdn'+iteration)+'-open-'+version.replaceAll('.','')+'/result.json'),9);
}
const mixed=json(join(native,'mixed-validation/summary.json'));
assert.equal(mixed.status,'passed');assert.equal(mixed.validation,true);assert.equal(mixed.qualifies24h,false);
assert.equal(mixed.cases.length,2);assert.deepEqual(mixed.cases.map(c=>c.devices),[2,3]);
for(const c of mixed.cases)assert.ok(c.backup.sha256&&c.backup.bytes>0,'verified full backup is required');
const tabs=phase('tab-close');
for(const version of versions){
 const comparison=json(join(tabs,version+'-comparison.json'));assert.equal(comparison.violations,0);
 for(const c of comparison.comparison)assert.ok(c.yaosStuck<=c.vanillaStuck);
 for(const mode of ['vanilla','yaos']){
  const r=json(join(tabs,label('tab-close','prefix','pdt'+iteration)+'-'+version.replaceAll('.','')+'-'+mode+'/result.json'));
  assert.equal(r.harnessError,null);assert.deepEqual(r.violations,[]);assert.equal(r.rows.length,18);
  for(const kind of ['mod-w','x','palette'])assert.equal(r.rows.filter(row=>row.mode===kind).length,6);
 }
}
const safety=phase('safety');
for(const version of versions)for(const family of ['local-undo','binary-undo']){
 const r=json(join(safety,label('safety','prefix','pds'+iteration)+'-'+version.replaceAll('.','')+'-'+family+'/result.json'));
 assert.equal(r.status,'passed');assert.deepEqual(r.violations,[]);assert.equal(r.recoveredCopies,1);
 if(family==='local-undo'){assert.equal(r.nativePreimages,4);assert.equal(r.killedProcesses,1);assert.equal(r.blockedOverwrites,1)}
 else{assert.equal(r.peerOverwrites,3);assert.equal(r.exactRawPreimages,3);assert.equal(r.processKills,1)}
}
const offline=phase('offline');
for(const version of versions){
 const r=json(join(offline,label('offline','prefix','pdo'+iteration)+'-'+version.replaceAll('.','')+'/confirmation.json'));
 assert.equal(r.obsidianVersion,version);assert.equal(r.offlinePeerEdits,1);assert.ok(r.remoteConfirmedPushes>=601);assert.ok(r.observedVersionSpan>=600);assert.equal(r.violations,0);
}
const keys=phase('key-survival');
for(const version of versions)for(const backend of ['basic','kwallet6'])for(const seed of [1,2,3]){
 const runLabel=label('key-survival','prefix','pdk'+iteration)+'-'+version.replaceAll('.','')+'-'+backend+'-'+seed;
 fileops(join(keys,runLabel+'/result.json'),1);
 const r=json(join(keys,runLabel+'-validation.json'));
 assert.equal(r.obsidianVersion,version);assert.equal(r.backend,backend==='basic'?'basic_text':'kwallet6');
 assert.equal(r.firstSessionKill9,1);assert.equal(r.unsavedDurablePrefixes,1);assert.equal(r.violations,0);
 const setup=json(join(keys,runLabel+'/setup-lifecycle.json'));assert.equal(setup.warmSetupQuit,false);
}
const plugins=phase('plugin-and-triple');
for(const version of versions){
 const dir=join(plugins,label('plugin-and-triple','triple','pdt'+(Number(iteration)+2))+'-'+version.replaceAll('.',''));
 const r=fileops(join(dir,'result.json'),3,3);assert.equal(r.devices,3);
 const actions=json(join(dir,'actions.json'));
 for(const key of ['a','b','c'])assert.ok(r.nativeFocus[key].checks>0&&actions.some(a=>a.dev===key&&a.op==='type'));
 const base=join(plugins,'plugin-matrix/'+label('plugin-and-triple','matrix','pdp'+iteration)+'-workflows-'+version.replaceAll('.',''));
 const f=json(join(base,'result.json'));assert.equal(f.status,'passed');assert.deepEqual(f.violations,[]);assert.equal(f.commands.length,3);assert.equal(f.renderedLists,1);assert.equal(f.searchSelections,1);
 const d=json(join(base+'-drawing','result.json'));assert.equal(d.status,'passed');assert.deepEqual(d.violations,[]);assert.equal(d.drawingEdits,1);assert.equal(d.peerSceneChecks,2);
}
const matrix=json(join(plugins,'plugin-matrix/summary.json'));assert.equal(matrix.length,12);
assert.equal(new Set(matrix.map(r=>r.version+'/'+r.plugins.join(','))).size,12);
assert.ok(matrix.every(r=>r.status==='passed'&&r.violations===0));
const filters=phase('full-prefilters');
for(const name of ['typecheck-client','lint','check-deps','guard-no-real-time','test-obsidian-oracle','test-client','test-sim','test-sim-suite1']){
 assert.equal(readFileSync(join(filters,name+'-status'),'utf8').trim(),'exit 0',name+' must complete');
 proofs.push({path:join(filters,name+'.log'),sha256:hash(join(filters,name+'.log'))});
}
const switches=phase('switch-matrix');
for(const version of versions)for(const [family,count]of [['small',40],['h2m',40],['stress',20],['hub3',20],['dirty',6],['dirty-h2m',6]]){
 const retained=campaign?.switchRetainedFamilies?.find(c=>c.version===version&&c.family===family);
 const prefix=(retained?.label??label('switch-matrix','prefix','pdsm'+iteration)+'-'+version.replaceAll('.','')+'-'+family)+'-v';
 const dirs=retained?[]:readdirSync(switches,{withFileTypes:true}).filter(e=>e.isDirectory()&&e.name.startsWith(prefix));if(!retained)assert.equal(dirs.length,1);
 const dir=retained?resolve(ROOT,'results',retained.dir):join(switches,dirs[0].name);assert.ok(dir.startsWith(ROOT+'/results/'));
 if(retained){
  assert.equal(hash(join(dir,'summary.json')),retained.summarySha256);
  for(const [file,sha]of Object.entries(retained.rawFileHashes)){const at=resolve(dir,file);assert.ok(at.startsWith(dir+'/'));assert.equal(hash(at),sha);}
  assert.ok(retained.backup.githubDigestVerified);assert.equal(hash(join(ROOT,'archives',retained.backup.archive)),retained.backup.sha256);
  const proof=json(join(dir,'family-proof.json'));assert.equal(proof.buildSha256,buildHash);assert.equal(proof.cases,count);assert.equal(proof.violations,0);
 }
 const r=json(join(dir,'summary.json'));assert.equal(r.length,count);
 const expectedCells=Array.from({length:['small','h2m','stress','hub3'].includes(family)?20:6},(_,i)=>i+1).flatMap(seed=>(['small','h2m'].includes(family)?[150,400]:[family.startsWith('dirty')?0:150]).map(gap=>seed+'/'+gap));
 assert.deepEqual(r.map(row=>row.seed+'/'+row.gap).sort(),expectedCells.sort(),'every required switch seed/gap exactly once');
 assert.ok(r.every(row=>row.problems===0&&(row.openDocsInTheGap??0)===0));
 assert.ok(r.reduce((sum,row)=>sum+(row.loadsWithAnEventInTheGap??0),0)>0,'native load-gap coverage required');
 const runLabel=prefix.slice(0,-2),last=resolve(r.at(-1).dir),proof=retained?join(switches,'retained-'+version+'-'+family+'-post-stop.json'):join(last,'post-stop-qualification.json');
 stoppedDeviceChecks+=Object.keys(checkStoppedDevices([runLabel+'-a',runLabel+'-b'],join(last,'expected-files.json'),proof)).length;json(proof);
}
const edits=phase('edit-matrix');
for(const version of versions){
 const r=json(join(edits,version,'summary.json'));assert.equal(r.length,48);assert.ok(r.every(row=>row.problems.length===0));
 const runLabel=label('edit-matrix','prefix','pdem'+iteration)+'-'+version.replaceAll('.',''),last=resolve(r.at(-1).dir),proof=join(last,'post-stop-qualification.json');
 stoppedDeviceChecks+=Object.keys(checkStoppedDevices([runLabel+'-a',runLabel+'-b'],join(last,'expected-files.json'),proof)).length;json(proof);
}
const files=phase('fileops-matrix'),fileCases=campaign?.fileOperationCases;
assert.ok(Array.isArray(fileCases));assert.equal(fileCases.length,60);
const tuples=versions.flatMap(v=>['mixed','rename','move','tabs','edit','dirty','disrupt','net','external','extoverlap'].flatMap(p=>[1,2,3].map(seed=>v+'/'+p+'/'+seed)));
assert.deepEqual(fileCases.map(c=>c.version+'/'+c.profile+'/'+c.seed).sort(),tuples.sort(),'every version/profile/seed is required exactly once');
assert.equal(new Set(fileCases.map(c=>c.phase+'/'+c.label)).size,60);
const combined=json(join(files,'all-cases-confirmation.json'));assert.equal(combined.totalSessions,60);assert.equal(combined.postStopDeviceChecks,120);assert.equal(combined.buildSha256,buildHash);uninterrupted(combined.awakeBaseline,combined.awakeEnd);
const witnesses=new Map(combined.cases.map(c=>[c.phase+'/'+c.label,c]));assert.equal(witnesses.size,60);
let retainedFileOperationSessions=0;
for(const c of fileCases){
 assert.equal(typeof c.retained,'boolean');assert.match(c.label,/^[a-z][a-z0-9]*-(1145|1150)-[a-z]+-[123]$/);assert.ok(c.label.endsWith('-'+c.version.replaceAll('.','')+'-'+c.profile+'-'+c.seed));
 const dir=join(resultDir(c.phase),c.label),proof=join(dir,'post-stop-qualification.json'),r=fileops(join(dir,'result.json'),30);
 assert.equal(r.label,c.label);assert.equal(r.profile,c.profile);assert.equal(r.seed,c.seed);assert.equal(r.obsidianVersion,c.version);
 const witness=witnesses.get(c.phase+'/'+c.label);assert.ok(witness);assert.equal(witness.resultSha256,hash(join(dir,'result.json')));assert.equal(witness.modelSha256,hash(join(dir,'model.json')));assert.equal(witness.harnessSnapshotSha256,hash(join(dir,'harness-snapshot.json')));json(join(dir,'harness-snapshot.json'));const caseProof=json(join(dir,'case-backup-proof.json'));assert.equal(caseProof.buildSha256,buildHash);
 for(const key of ['a','b'])assert.equal(hash(join(device(c.label+'-'+key).vault,'.obsidian/plugins/yaos/main.js')),buildHash,'selected case installed another bundle');
 stoppedDeviceChecks+=Object.keys(checkStoppedDevices([c.label+'-a',c.label+'-b'],join(dir,'model.json'),proof)).length;json(proof);
 if(c.retained)retainedFileOperationSessions++;
}
assert.equal(campaign.fileOperationCaseCounts.retained,retainedFileOperationSessions);assert.equal(campaign.fileOperationCaseCounts.fresh,60-retainedFileOperationSessions);assert.equal(combined.retainedSessions,retainedFileOperationSessions);assert.equal(combined.freshSessions,60-retainedFileOperationSessions);
assert.equal(stoppedDeviceChecks,148);assert.equal(explorerDeviceChecks,4);assert.equal(rootCommandDeviceChecks,4);assert.equal(editorFocusDeviceChecks,4);assert.equal(externalMergeDeviceChecks,4);assert.equal(folderWatcherDeviceChecks,4);
const result={realSuiteGreen:true,buildSha256:buildHash,productSource:source,sourceCheck,harnessSource:git('rev-parse','HEAD'),harnessTree:git('rev-parse','HEAD:e2e/obsidian'),qualifiedAt:new Date().toISOString(),versions,iteration,date,campaign:campaign?.name??null,proofs,counts:{folderWatcherDeviceChecks,retainedFileOperationSessions,freshFileOperationSessions:60-retainedFileOperationSessions,externalMergeDeviceChecks,editorFocusDeviceChecks,rootCommandDeviceChecks,explorerDeviceChecks,saveReadDeviceChecks,initialSaveDeviceChecks,nativeLoadingDeviceChecks,stoppedDeviceChecks,reloadCases:12,drawingCases:6,permanentCases:38,tabCloses:72,keySurvivalCases:12,pluginCompatibilityCases:12,switchCases:264,editCases:96,fileOperationSessions:60},violations:0};
mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(result,null,2));
console.log(JSON.stringify({realSuiteGreen:true,buildSha256:buildHash,proofs:proofs.length,out}));
