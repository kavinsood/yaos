// Native attachment overwrite -> raw preimage -> process kill -> real recovery UI. No app write APIs.
import assert from 'node:assert/strict';
import{existsSync,mkdirSync,readFileSync,readdirSync,statSync,writeFileSync}from'node:fs';
import{spawnSync}from'node:child_process';import{join}from'node:path';
import{ROOT,down,kill9,relaunch}from'./bench.mjs';
import{Dev,waitFor,sleep}from'./fileops.mjs';import{saveIndexedDB}from'./indexeddb.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1]};
const label=arg('--label'),build=arg('--build'),relay=arg('--relay'),out=arg('--out'),asar=arg('--asar','1.14.5'),port=arg('--port','9461');
assert.ok(label&&build&&relay&&out&&out.startsWith(ROOT+'/results/'));mkdirSync(out,{recursive:true});
const file='assets/recovery-raw.png';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
const versions=[101,211,307,419].map((n,i)=>Buffer.concat([png,Buffer.from(Array.from({length:n},(_,j)=>(j*73+i*41)%256))]));
writeFileSync(join(out,'input-bytes.json'),JSON.stringify({file,versions:versions.map(b=>b.toString('base64'))},null,2));
const setup=[{op:'closed-attachment-setup',steps:[[{dev:'a',op:'open',path:'merge note.md',via:'explorer'}],[{dev:'b',op:'open',path:'merge note.md',via:'explorer'}]]}];
writeFileSync(join(out,'setup-replay.json'),JSON.stringify(setup));
const child=spawnSync(process.execPath,[new URL('./exp-fileops.mjs',import.meta.url).pathname,'--label',label,'--build',build,'--relay',relay,'--out',join(out,'setup'),'--asar',asar,'--port',port,'--profile','external','--vault-seed','1','--replay',join(out,'setup-replay.json')],{encoding:'utf8',timeout:15*60000,maxBuffer:32<<20});
writeFileSync(join(out,'setup.log'),(child.stdout??'')+'\n'+(child.stderr??''));
const result={label,obsidianVersion:asar,status:'running',peerOverwrites:0,exactRawPreimages:0,processKills:0,recoveredCopies:0,violations:[]};
const devs={};
function raw(root){const map=new Map();const walk=(dir,prefix='')=>{for(const n of readdirSync(dir)){if(['.obsidian','.trash','.git','.DS_Store'].includes(n))continue;const p=join(dir,n),rel=prefix+n;if(statSync(p).isDirectory())walk(p,rel+'/');else map.set(rel,readFileSync(p))}};walk(root);return map}
function entries(d){const dir=join(d.vault,'.obsidian/plugins/yaos/undo');if(!existsSync(dir))return[];return readdirSync(dir).filter(n=>n.endsWith('.json')).map(n=>{const e=JSON.parse(readFileSync(join(dir,n),'utf8'));return{...e,bytes:readFileSync(join(dir,e.id+'.bin'))}}).filter(e=>e.path===file)}
let expected,allowed=[];
async function check(){
 for(const d of Object.values(devs)){
  const disk=raw(d.vault);
  for(const[p,t]of disk){const valid=p===file?allowed.some(b=>b.equals(t)):expected.get(p)?.equals(t);if(!valid){await sleep(150);const again=readFileSync(join(d.vault,p));assert.ok(p===file?allowed.some(b=>b.equals(again)):expected.get(p)?.equals(again),'unmodeled raw file '+p)}}
  for(const l of await d.leaves())if(l.type==='markdown'&&l.path&&l.text!==null&&!l.working)assert.ok(expected.get(l.path)?.equals(Buffer.from(l.text)),'editor changed another note');
 }
}
async function settle(){let since=0;await waitFor(async()=>{await check();for(const d of Object.values(devs)){const disk=raw(d.vault);if(disk.size!==expected.size||[...expected].some(([p,b])=>!disk.get(p)?.equals(b))||!/YAOS: synced/.test(await d.status())){since=0;return false}}since ||= Date.now();return Date.now()-since>=2500},{timeoutMs:120000,pollMs:200,what:'all independent raw bytes and peers converge'})}
try{
 assert.equal(child.status,0,'real setup failed');
 expected=raw(join(ROOT,'originals','fo-g1'));
 for(const k of ['a','b']){devs[k]=await new Dev(label+'-'+k).connect();devs[k].traceFile=join(out,'trace-live-'+k+'.ndjson');await devs[k].ensureTracer(readFileSync(new URL('./tracer.js',import.meta.url),'utf8'))}
 for(const[i,k]of ['a','a','b','a'].entries()){
  const d=devs[k];mkdirSync(join(d.vault,'assets'),{recursive:true});allowed.push(versions[i]);expected.set(file,versions[i]);writeFileSync(join(d.vault,file),versions[i]);await settle();
  if(i){const peer=devs[k==='a'?'b':'a'];result.peerOverwrites++;assert.ok(entries(peer).some(e=>e.bytes.equals(versions[i-1])),'missing exact raw preimage on '+peer.name);result.exactRawPreimages++}
 }
 // The newest B preimage is predetermined version 3; never infer expected bytes from a recovered file.
 const b=devs.b;assert.ok(entries(b).some(e=>e.bytes.equals(versions[2])));
 b.o.close();await kill9(b.name);result.processKills++;await relaunch(b.name);await b.connect();await b.ensureTracer(readFileSync(new URL('./tracer.js',import.meta.url),'utf8'));await settle();
 await b.front();await b.o.palette('YAOS: Browse local recovery copies');
 const point=await waitFor(()=>b.ev(`(()=>{for(const row of document.querySelectorAll('.modal .setting-item')){if(row.querySelector('.setting-item-name')?.textContent!==${JSON.stringify(file)})continue;const el=row.querySelector('button');el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}}return null})()`),{what:'native binary recovery button'});
 await b.o.clickAt(point.x,point.y);
 const recovered=await waitFor(()=>[...raw(b.vault)].find(([p,bytes])=>!expected.has(p)&&p.startsWith('assets/recovery-raw (YAOS recovery ')&&p.endsWith('.png')&&bytes.equals(versions[2]))?.[0],{what:'exact predetermined raw bytes in a recovered sibling'});
 assert.ok(readFileSync(join(b.vault,file)).equals(versions[3]));expected.set(recovered,versions[2]);result.recoveredCopies++;await b.o.press('Escape');await settle();result.status='passed';
}catch(e){result.status='failed';result.violations.push({kind:'binary-recovery',message:String(e.message??e),stack:e.stack});process.exitCode=1}
finally{
 for(const[k,d]of Object.entries(devs)){writeFileSync(join(out,'journal-'+k+'.json'),JSON.stringify(entries(d).map(({bytes,...e})=>({...e,base64:bytes.toString('base64')})),null,2));await d.shot(join(out,'screenshot-'+k+'.png'));writeFileSync(join(out,'trace-'+k+'.json'),JSON.stringify(await d.traceEvents()));if(result.status==='failed')await saveIndexedDB(d.o.c,join(out,'indexeddb-'+k+'.json'));d.o.close()}
 writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));if(result.status==='passed'){await down(label+'-a');await down(label+'-b')}console.log(JSON.stringify(result))
}
