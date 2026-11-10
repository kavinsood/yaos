// Export durable action input after a normal run, harness crash or machine restart.
// node e2e/obsidian/replay-journal.mjs --journal ACTIONS.ndjson --out NEW_DIRECTORY [--include-planned]
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {readJournal,recoverActionReplay} from './journal.mjs';
import {recoverSwitchActions} from './switch-recording.mjs';
const arg=k=>{const i=process.argv.indexOf(k);return i<0?undefined:process.argv[i+1]};
const source=arg('--journal'),out=arg('--out');
assert.ok(source&&out,'--journal FILE and fresh --out DIRECTORY required');
const parsed=readJournal(source,{allowTruncatedTail:true});
if(parsed.records[0].data.kind==='switch'){
 assert.ok(!process.argv.includes('--include-planned'),'--include-planned is a file-operation replay option; switch recovery already reports incomplete iteration plans');
 const recovered=recoverSwitchActions(parsed);
 mkdirSync(resolve(out),{recursive:false,mode:0o700});
 writeFileSync(join(out,'actions.json'),JSON.stringify(recovered.actions,null,2)+'\n',{flag:'wx',mode:0o600});
 const {actions,...capture}=recovered;
 const report={schema:1,mode:'switch-action-input-only',source:resolve(source),metadata:parsed.records[0].data,...capture,plannedActions:actions.length,safeToResumeExistingApp:false,replayStartsFresh:true,limits:'Resolved switch iteration plans only. An incomplete iteration may not have dispatched its click or may already have changed the old app. This is not strict full-provenance or deterministic execution replay.'};
 writeFileSync(join(out,'recovery.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({actions:resolve(out,'actions.json'),report:resolve(out,'recovery.json'),plannedActions:actions.length,incompleteActionIndexes:recovered.incompleteActionIndexes,truncatedTail:recovered.truncatedTail,safeToResumeExistingApp:false}));
}else{
const recovered=recoverActionReplay(parsed,{includePlanned:process.argv.includes('--include-planned')});
mkdirSync(resolve(out),{recursive:false,mode:0o700});
writeFileSync(join(out,'replay.json'),JSON.stringify(recovered.replay,null,2)+'\n',{flag:'wx',mode:0o600});
writeFileSync(join(out,'recovery.json'),JSON.stringify({...recovered.report,source:resolve(source)},null,2)+'\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify({replay:resolve(out,'replay.json'),report:resolve(out,'recovery.json'),dispatchedActions:recovered.report.dispatchedActions,uncertainActionIds:recovered.report.uncertainActionIds,truncatedTail:recovered.report.truncatedTail,safeToResumeExistingApp:false}));
}
