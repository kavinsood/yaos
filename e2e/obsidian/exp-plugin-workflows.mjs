import {snapshotHarness} from "./source-snapshot.mjs";
// Actual plugin commands, rendering and search; all writes are driven through native input.
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,up,down,createVault,pair} from './bench.mjs';
import {writeVault} from './gen-vault.mjs';
import {EXTRA_PLUGINS} from './plugin-matrix.mjs';
import {readNotes} from './restore.mjs';
import {Dev,World,settle,transientCheck,saveEvidence,waitFor} from './fileops.mjs';
import {OPS} from './fileops-actions.mjs';
import {freezeDevices} from './freeze.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1]};
const label=arg('--label'),out=arg('--out'),build=arg('--build'),relay=arg('--relay'),version=arg('--asar','1.14.5');
assert.ok(label&&out&&build&&relay);mkdirSync(out,{recursive:true});
snapshotHarness(out);
const orig=join(ROOT,'originals',label),empty=orig+'-empty',names={a:label+'-a',b:label+'-b'};
const inputs={
 'qa templater.md':'Before\n<% "YAOS literal expanded output" %>\nAfter\n',
 'qa linter.md':'Linter proof   \nnext line   \n',
 'qa dataview.md':'# QA query\n\n```dataview\nLIST FROM "qa data"\nSORT file.name ASC\n```\n',
 'qa data/qa alpha.md':'QA data alpha\n',
 'qa data/qa beta.md':'QA data beta\n',
 'qa omnisearch unique74239.md':'Native search target unique74239\n',
};
const result={version,status:'running',commands:[],renderedLists:0,searchSelections:0,violations:[],harnessError:null};
let w;
try{
 await writeVault(orig,1,{extraPlugins:EXTRA_PLUGINS.map(p=>p.id)});
 for(const[path,text]of Object.entries(inputs)){mkdirSync(join(orig,path,'..'),{recursive:true});writeFileSync(join(orig,path),text)}
 // Only this deterministic rule is enabled; automatic linting is off.
 writeFileSync(join(orig,'.obsidian/plugins/obsidian-linter/data.json'),JSON.stringify({
  ruleConfigs:{'trailing-spaces':{enabled:true,twoSpaceLineBreak:false}},
  lintOnSave:false,lintOnFileChange:false,enableDiffPreviewView:false,
  settingsConvertedToConfigKeyValues:true,textAreaSettingsConvertedToListItemSettings:true,defaultArrayStyleMovedToCommonStyles:true,
 }));
 const expected=readNotes(orig);
 await up(names.a,{port:9461,from:orig,build,asar:version});
 await createVault(names.a,{relay,vaultName:label+'-'+Date.now().toString(36)});
 mkdirSync(empty,{recursive:true});cpSync(join(orig,'.obsidian'),join(empty,'.obsidian'),{recursive:true});
 await up(names.b,{port:9462,from:empty,build,asar:version});await pair(names.a,names.b);
 const devs={a:await new Dev(names.a).connect(),b:await new Dev(names.b).connect()};
 const trace=readFileSync(new URL('./tracer.js',import.meta.url),'utf8');
 w=new World({devs,orig:expected,rng:()=>0,out,traceSrc:trace,label});
 const check=async()=>{for(const[k,d]of Object.entries(devs))await transientCheck(w,k,{disk:d.disk(),leaves:await d.leaves()});assert.equal(w.violations.length,0,'independent plugin-workflow oracle');assert.ok(await settle(w));assert.equal(w.violations.length,0)};
 const open=async(key,path)=>{const a={dev:key,op:'open',path,via:'explorer'};w.actions.push(a);await OPS.open(w,devs[key],a);await devs[key].ensureTracer(trace);await check()};
 const command=async(id)=>{const d=devs.a;const name=await d.ev(`app.commands.listCommands().find(c=>c.id===${JSON.stringify(id)})?.name`);assert.ok(name,'actual command registered: '+id);await d.front();w.actions.push({dev:'a',op:'plugin-command',id,name});await d.o.palette(name);result.commands.push({id,name})};
 await check();
 for(const key of ['a','b'])await open(key,'qa templater.md');
 w.rebase('qa templater.md','Before\nYAOS literal expanded output\nAfter\n');
 await command('templater-obsidian:replace-in-file-templater');await check();
 for(const key of ['a','b'])await open(key,'qa linter.md');
 w.rebase('qa linter.md','Linter proof\nnext line\n');
 await command('obsidian-linter:lint-file');await check();
 await open('a','qa dataview.md');await devs.a.front();await devs.a.o.press('e',devs.a.o.MOD);
 const rows=await waitFor(()=>devs.a.ev(`(()=>{const rows=[...document.querySelectorAll('.markdown-preview-view .dataview.list-view-ul > li')].filter(e=>e.getClientRects().length>0).map(e=>e.textContent.trim());return rows.length===2&&rows[0]==='qa alpha'&&rows[1]==='qa beta'?rows:null})()`),{timeoutMs:30000,what:'actual visible Dataview query renders exactly the two predetermined files'});
 result.renderedLists++;result.dataviewRows=rows;await check();
 await devs.a.o.click('.markdown-preview-view .dataview.list-view-ul .internal-link','qa alpha');
 await waitFor(async()=> (await devs.a.recent())?.path==='qa data/qa alpha.md',{what:'Dataview result link opens its actual note'});await check();
 await command('omnisearch:show-modal');
 await devs.a.o.click('.omnisearch-modal input.prompt-input');await devs.a.o.insertText('unique74239');
 await devs.a.o.find('.omnisearch-result','qa omnisearch unique74239',{timeoutMs:30000});
 await devs.a.o.click('.omnisearch-result','qa omnisearch unique74239');
 await waitFor(async()=> (await devs.a.recent())?.path==='qa omnisearch unique74239.md',{what:'actual Omnisearch result opens the predetermined note'});
 result.searchSelections++;await check();
 const type={dev:'a',op:'type',path:'qa omnisearch unique74239.md',text:' zq-edit-after-plugin-search',delay:0,awaitBound:true};w.actions.push(type);await OPS.type(w,devs.a,type);await check();
 result.status='passed';
}catch(e){result.status='failed';result.harnessError=String(e.stack??e);process.exitCode=1}
if(w){result.violations=w.violations;await saveEvidence(w,result,out);for(const d of Object.values(w.devs))d.o.close()}
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
if(result.status==='passed'){await down(names.a);await down(names.b)}
else if(process.platform==='linux'){try{freezeDevices(Object.values(names),join(out,'frozen-processes.json'))}catch(error){writeFileSync(join(out,'freeze-error.json'),JSON.stringify({error:String(error)}))}}
console.log(JSON.stringify(result,null,2));
