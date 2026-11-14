// Runner contract checks use stub executables, never real Obsidian/Xvfb/D-Bus.
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const repo=resolve(new URL('../..',import.meta.url).pathname);
const script=join(repo,'run_finite_suite.sh');

test('finite plan enumerates every required cell exactly once without launching tools',()=>{
 const result=spawnSync('bash',[script,'--list'],{cwd:repo,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 const lines=result.stdout.trim().split('\n'),names=lines.map(line=>line.split('\t')[0]);
 assert.equal(names.length,516);assert.equal(new Set(names).size,516);
 const counts={};for(const name of names){const family=name.split('-')[0];counts[family]=(counts[family]??0)+1}
 assert.deepEqual(counts,{regression:40,switch:264,edit:96,fileops:60,plugin:12,lifecycle:24,tabs:6,keys:12,triple:2});
 assert.ok(!result.stdout.includes('soak.mjs'));assert.ok(!result.stdout.includes('resume-from'));
 const labels=lines.flatMap(line=>[...line.matchAll(/--label ([^ ]+)/g)].map(m=>m[1]));
 assert.ok(labels.length>400);assert.ok(labels.every(label=>/^[a-z0-9][a-z0-9-]*$/.test(label)));
});

test('targeted manifest selects all88failures plus12explicitcontrols, without the other passes',()=>{
 const manifest=join(repo,'e2e/obsidian/campaigns/finite-failures-20261114.txt');
 const result=spawnSync('bash',[script,'--list','--case-list',manifest],{cwd:repo,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 const ids=result.stdout.trim().split('\n').map(line=>line.split('\t')[0]);
 assert.equal(ids.length,100);assert.equal(new Set(ids).size,100);
 const failed=JSON.parse(readFileSync(join(repo,'docs/finite-suite-audit-2026-11-14.json'),'utf8')).cases.map(c=>c.id);
 assert.ok(failed.every(id=>ids.includes(id)));
 const controls=ids.filter(id=>!failed.includes(id));assert.equal(controls.length,12);
 assert.ok(controls.every(id=>/large-rename$|^plugin-.*-all$|^tabs-.*-(vanilla|owner)$|^keys-.*-basic-s1$|^triple-/.test(id)));
});

test('unknown and duplicate exact selections fail before any display or test starts',t=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-finite-selection-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const [name,body]of [['unknown','not-a-real-case\n'],['duplicate','triple-1.14.5\ntriple-1.14.5\n']]){
  const file=join(dir,name+'.txt');writeFileSync(file,body);
  const result=spawnSync('bash',[script,'--case-list',file],{cwd:repo,encoding:'utf8'});
  assert.equal(result.status,2);assert.equal(result.stdout,'');assert.match(result.stderr,/Unknown case|Invalid or duplicate/);
 }
});

function fixture(t,{timeout=false,pass=false,archiveFail=false,rewrite=false}={}){
 const home=mkdtempSync(join(tmpdir(),'yaos-finite-contract-'));
 t.after(()=>rmSync(home,{recursive:true,force:true}));
 const root=join(home,'yaos-bench'),bin=join(home,'bin'),build=join(root,'builds','fixture'),out=join(root,'results','contract');
 mkdirSync(bin,{recursive:true});mkdirSync(build,{recursive:true});
 writeFileSync(join(build,'main.js'),'fixture');writeFileSync(join(build,'manifest.json'),'{}');
 const executable=(name,body)=>writeFileSync(join(bin,name),'#!/usr/bin/env bash\n'+body+'\n',{mode:0o700});
 executable('Xvfb','echo 198 >&3\nexec sleep 60');
 executable('openbox','exec sleep 60');
 executable('xdpyinfo','exit 0');executable('xauth','exit 0');
 executable('dbus-update-activation-environment','printf "%s\\n" "$DISPLAY" "$XAUTHORITY" > "$HOME/activation-display"');
 executable('dbus-run-session','printf "%s\\n" "${DISPLAY-unset}" "${XAUTHORITY-unset}" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" > "$HOME/bus-environment"; shift; exec "$@"');
 if(archiveFail)executable('tar','exit 2');
 executable('kwalletd6','exit 1');executable('qdbus6','exit 1');
 executable('mock-app',rewrite?'exec sleep 60':'sleep 60 &\nprintf "%s\\n" "$!" > "$2"\nwait');
 executable('fixture-node',`
 if [[ $1 == -e ]]; then exit 0; fi
 printf '%s\\n' "$*" >> "$HOME/invocations"
 dir= seed=
 while (($#)); do
   case $1 in --out) dir=$2; shift;; --seed) seed=$2; shift;; esac
   shift
 done
 if [[ -n $dir ]]; then mkdir -p "$dir"; echo evidence > "$dir/evidence.txt"; fi
 if [[ $seed == 1 ]]; then
   marker=$YAOS_FINITE_CASE
   env -i PATH="$PATH" mock-app "--yaos-finite-marker=$marker" "$dir/renderer.pid" &
   app_pid=$!
   printf '%s\\n' "$app_pid" > "$dir/detached-child.pid"
   printf '%s\\t%s\\t%s-a\\n' "$app_pid" "$(awk '{print $22}' /proc/$app_pid/stat)" "$marker" >> "$YAOS_FINITE_PID_FILE"
   ${pass?'exit 0':timeout?'exec sleep 60':'exit 7'}
 fi
 exit 0`);
 const env={...process.env,HOME:home,DISPLAY:':999',XAUTHORITY:'/owner/Xauthority',PATH:bin+':'+process.env.PATH,NODE:join(bin,'fixture-node'),CASE_TIMEOUT:timeout?'1':'20'};
 return {home,out,run:()=>spawnSync('bash',[script,'--build',build,'--relay','https://synthetic.invalid','--out',out,'--only','keys-1.14.5-basic-s[12]'],{cwd:repo,env,encoding:'utf8',timeout:30000})};
}

test('failure is archived once, next independent case runs, overall exit is 1',t=>{
 const f=fixture(t),r=f.run();assert.equal(r.status,1,r.stderr+'\n'+r.stdout);
 const rows=readFileSync(join(f.out,'results.tsv'),'utf8').trim().split('\n');
 assert.equal(rows.length,3);assert.match(rows[1],/^keys-1\.14\.5-basic-s1\t7\t0\t0$/);
 assert.match(rows[2],/^keys-1\.14\.5-basic-s2\t0\t0\t0$/);
 const archive=join(f.out,'failures','keys-1.14.5-basic-s1.logs.tar.gz');
 assert.ok(existsSync(archive));
 const tar=spawnSync('tar',['-tzf',archive],{encoding:'utf8'});assert.equal(tar.status,0);assert.match(tar.stdout,/evidence.txt/);
 const commands=readFileSync(join(f.home,'invocations'),'utf8').trim().split('\n');
 assert.equal(commands.filter(s=>s.includes('--seed 1')).length,1);
 assert.equal(commands.filter(s=>s.includes('--seed 2')).length,1);
 assert.match(readFileSync(join(f.out,'status.txt'),'utf8'),/full_suite=false/);
 const bus=readFileSync(join(f.home,'bus-environment'),'utf8').trim().split('\n');
 assert.deepEqual(bus.slice(0,2),['unset','unset']);
 assert.ok(bus.slice(2).every(p=>p.startsWith(join(f.home,'yaos-bench/keyrings/finite-'))));
 const activation=readFileSync(join(f.home,'activation-display'),'utf8').trim().split('\n');
 assert.deepEqual(activation,[':198',join(f.out,'Xauthority')]);
 const pid=Number(readFileSync(join(f.out,'keys-1.14.5-basic-s1/detached-child.pid'),'utf8'));
 if(existsSync('/proc/'+pid+'/stat'))assert.match(readFileSync('/proc/'+pid+'/stat','utf8'),/\) Z /,'detached child must have exited before continuing');
 const renderer=Number(readFileSync(join(f.out,'keys-1.14.5-basic-s1/renderer.pid'),'utf8'));
 if(existsSync('/proc/'+renderer+'/stat'))assert.match(readFileSync('/proc/'+renderer+'/stat','utf8'),/\) Z /,'unmarked environment-scrubbed renderer must have exited');
});

test('a timed-out case fails and the next case still executes',t=>{
 const f=fixture(t,{timeout:true}),r=f.run();assert.equal(r.status,1,r.stderr+'\n'+r.stdout);
 const rows=readFileSync(join(f.out,'results.tsv'),'utf8');
 assert.match(rows,/keys-1\.14\.5-basic-s1\t124\t0\t0/);
 assert.match(rows,/keys-1\.14\.5-basic-s2\t0\t0\t0/);
});

test('all selected cases passing exits zero without failure archives',t=>{
 const f=fixture(t,{pass:true}),r=f.run();assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
 assert.match(readFileSync(join(f.out,'status.txt'),'utf8'),/failed=0/);
 assert.ok(!existsSync(join(f.out,'failures','keys-1.14.5-basic-s1.logs.tar.gz')));
});

test('archive errors remain failures and do not prevent the next test',t=>{
 const f=fixture(t,{archiveFail:true}),r=f.run();assert.equal(r.status,1,r.stderr+'\n'+r.stdout);
 const rows=readFileSync(join(f.out,'results.tsv'),'utf8');
 assert.match(rows,/keys-1\.14\.5-basic-s1\t7\t0\t1/);
 assert.match(rows,/keys-1\.14\.5-basic-s2\t0\t0\t0/);
});

test('PID/start-time receipt also contains an app that rewrites its command line',t=>{
 const f=fixture(t,{rewrite:true}),r=f.run();assert.equal(r.status,1,r.stderr+'\n'+r.stdout);
 const pid=Number(readFileSync(join(f.out,'keys-1.14.5-basic-s1/detached-child.pid'),'utf8'));
 if(existsSync('/proc/'+pid+'/stat'))assert.match(readFileSync('/proc/'+pid+'/stat','utf8'),/\) Z /);
 assert.match(readFileSync(join(f.out,'results.tsv'),'utf8'),/keys-1\.14\.5-basic-s2\t0\t0\t0/);
});
