// The Linux bench must hold its own sleep inhibitor. A suspend invalidates an active soak clock.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export function requireBenchInhibitor(rows,uid){
 const row=rows.find(r=>r.who==='YAOS-bench'&&r.uid===uid&&r.mode==='block'&&['sleep','idle','handle-lid-switch'].every(k=>r.what.split(':').includes(k)));
 assert.ok(row,'YAOS bench sleep/idle/lid inhibitor is required');return row.pid;
}
export function awakeSnapshot(){
 if(process.platform!=='linux')return null;
 const text=readFileSync('/sys/power/suspend_stats/success','utf8').trim();assert.match(text,/^\d+$/);
 const rows=JSON.parse(execFileSync('systemd-inhibit',['--list','--json=short'],{encoding:'utf8',timeout:5000}));
 return{suspendCount:Number(text),inhibitorPid:requireBenchInhibitor(rows,process.getuid())};
}
export function assertNoSuspend(before,after=awakeSnapshot()){
 if(before===null)return after;
 assert.ok(after);assert.equal(after.suspendCount,before.suspendCount,'system suspended: invalidate the real-session clock and start a fresh run');return after;
}
export function activeElapsedMs(start,end=process.hrtime.bigint()){
 assert.ok(end>=start);return Number((end-start)/1000000n);
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))console.log(JSON.stringify(awakeSnapshot()));
