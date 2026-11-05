// Read-only unattended queue heartbeat; never print device credentials or vault contents.
import {appendFileSync,readFileSync,readdirSync} from 'node:fs';
import {homedir,loadavg,freemem} from 'node:os';
import {join} from 'node:path';
import {awakeSnapshot} from './linux-awake.mjs';
const root=join(homedir(),'yaos-bench');
const config=JSON.parse(readFileSync(join(root,'run/watch.json'),'utf8'));
const statuses=Object.fromEntries(config.results.map(name=>{
 try{return[name,readFileSync(join(root,'results',name,'status'),'utf8').trim()]}
 catch{return[name,'not started']}
}));
const sessions=Object.fromEntries((config.summaries??[]).map(name=>{
 try{
  const r=JSON.parse(readFileSync(join(root,'results',name,'summary.json'),'utf8'));
  return[name,{status:r.status,qualifies24h:r.qualifies24h,clockResetRequired:r.clockResetRequired??false,actualRandomHours:(r.actualRandomMs??0)/3600000,cases:r.cases?.length??0}];
 }catch{return[name,{status:'not started'}]}
}));
const apps=[];
for(const pid of readdirSync('/proc').filter(p=>/^\d+$/.test(p))){
 try{
  // Electron rewrites argv into a single process-title argument on Linux.
  const command=readFileSync('/proc/'+pid+'/cmdline','utf8').replaceAll('\0',' ');
  if(command.includes(' --user-data-dir='+root+'/profiles/')&&!/ --type=/.test(command)&&command.startsWith(root+'/apps/'))apps.push(Number(pid));
 }catch{/* process exited */}
}
let awake;try{awake=awakeSnapshot()}catch(error){awake={error:String(error)}}
appendFileSync(join(root,'run/heartbeat.ndjson'),JSON.stringify({at:new Date().toISOString(),load:loadavg(),freeMiB:Math.round(freemem()/1048576),apps,statuses,sessions,awake})+'\n');
