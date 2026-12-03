// Freeze explicitly named bench apps only, after screenshots, traces and IDB dumps are captured.
import assert from 'node:assert/strict';
import{readFileSync,readdirSync,writeFileSync}from'node:fs';
import{join,resolve}from'node:path';
import{ROOT}from'./bench.mjs';
export function freezeDevices(names,out){
 assert.equal(process.platform,'linux','native freeze is a Linux bench operation');
 assert.ok(names.length>0&&names.length<=3&&new Set(names).size===names.length);
 for(const name of names)assert.match(name,/^[a-z0-9][a-z0-9-]*$/);
 assert.ok(resolve(out).startsWith(ROOT+'/results/'));
 const snapshot=()=>{
  const rows=new Map();
  for(const pid of readdirSync('/proc').filter(p=>/^\d+$/.test(p)))try{
   const stat=readFileSync('/proc/'+pid+'/stat','utf8'),parent=Number(stat.slice(stat.lastIndexOf(')')+2).trim().split(/\s+/)[1]);
   const command=readFileSync('/proc/'+pid+'/cmdline','utf8').replaceAll('\0',' ');
   rows.set(Number(pid),{parent,command});
  }catch{/* Processes can exit while /proc is read. */}
  return rows;
 };
 const matched=[];
 for(const[pid,{command}]of snapshot())if(command.startsWith(ROOT+'/apps/')){
  const name=names.find(n=>command.includes('--user-data-dir='+join(ROOT,'profiles',n)+' '));
  if(name)matched.push({pid,name,main:!command.includes('--type=')});
 }
 const stopped=new Set(),selected=new Set(matched.map(r=>r.pid));
 const stop=pid=>{try{process.kill(pid,'SIGSTOP');stopped.add(pid)}catch(error){if(error.code!=='ESRCH')throw error}};
 for(const row of matched.filter(r=>r.main))stop(row.pid);
 for(const row of matched)if(!stopped.has(row.pid))stop(row.pid);
 // Re-scan after stopping known processes to include children born during the first scan.
 for(let scan=0;scan<2;scan++){
  const descendants=snapshot();
  for(let changed=true;changed;){changed=false;for(const[pid,{parent}]of descendants)if(selected.has(parent)&&!selected.has(pid)){selected.add(pid);changed=true}}
  for(const pid of selected)if(!stopped.has(pid))stop(pid);
 }
 const result={capturedAt:new Date().toISOString(),names,roots:matched.filter(r=>r.main),processes:[...stopped].sort((a,b)=>a-b),missing:names.filter(n=>!matched.some(r=>r.name===n))};
 writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});return result;
}
