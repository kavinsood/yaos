// Recorded native failure: the private D-Bus activated portal/ksecretd on DISPLAY:0
// with unset XDG paths. Check the actual launcher passes isolation BEFORE D-Bus starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {homedir,tmpdir} from 'node:os';
test('desktop service activation receives isolated paths before the bus daemon is launched',{skip:process.platform!=='linux'},t=>{
 if(spawnSync('bash',['-c','command -v Xvfb openbox xdpyinfo xauth dbus-run-session >/dev/null']).status!==0){t.skip('X11 bench prerequisites unavailable');return;}
 const dir=mkdtempSync(join(tmpdir(),'yaos-display-env-')),capture=join(dir,'args');
 try{
  writeFileSync(join(dir,'systemd-run'),'#!/bin/sh\nprintf "%s\\0" "$@" > "$YAOS_ENV_CAPTURE"\n',{mode:0o700});
  const r=spawnSync('bash',[new URL('./linux-display.sh',import.meta.url).pathname],{env:{...process.env,PATH:dir+':'+process.env.PATH,YAOS_ENV_CAPTURE:capture},encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const args=readFileSync(capture,'utf8').split('\0'),bus=args.indexOf('/usr/bin/dbus-run-session'),env=args.indexOf('/usr/bin/env');
  assert.ok(env>=0&&bus>env,'isolation must precede daemon creation, not just its child shell');
  const before=args.slice(env,bus),root=join(homedir(),'yaos-bench/run/desktop-services');
  for(const value of ['DISPLAY=:99','XDG_CURRENT_DESKTOP=Openbox','QT_QPA_PLATFORM=xcb',...['CONFIG','DATA','CACHE','RUNTIME'].map(k=>'XDG_'+k+'_HOME='+root+'/'+k.toLowerCase()).filter(s=>!s.startsWith('XDG_RUNTIME_'))])assert.ok(before.includes(value),'missing private activation setting '+value);
  assert.ok(before.includes('XDG_RUNTIME_DIR='+root+'/runtime'));
  assert.ok(before.includes('WAYLAND_DISPLAY')&&before.includes('SESSION_MANAGER'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
