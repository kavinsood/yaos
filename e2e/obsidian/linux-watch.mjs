// Read-only unattended queue heartbeat; never print device credentials or vault contents.
import {appendFileSync,readFileSync,readdirSync} from 'node:fs';
import {homedir,loadavg,freemem} from 'node:os';
import {join} from 'node:path';
const root=join(homedir(),'yaos-bench');
const config=JSON.parse(readFileSync(join(root,'run/watch.json'),'utf8'));
const statuses=Object.fromEntries(config.results.map(name=>{
 try{return[name,readFileSync(join(root,'results',name,'status'),'utf8').trim()]}
 catch{return[name,'not started']}
}));
const apps=[];
for(const pid of readdirSync('/proc').filter(p=>/^\d+$/.test(p))){
 try{
  const args=readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');
  if(args.some(a=>a.startsWith('--user-data-dir='+root+'/profiles/'))&&!args.some(a=>a.startsWith('--type=')))apps.push(Number(pid));
 }catch{/* process exited */}
}
appendFileSync(join(root,'run/heartbeat.ndjson'),JSON.stringify({at:new Date().toISOString(),load:loadavg(),freeMiB:Math.round(freemem()/1048576),apps,statuses})+'\n');
