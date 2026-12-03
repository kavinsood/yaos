#!/usr/bin/env bash
# Source from the single finite runner on its private bus, after Xvfb setup.
# The existing synthetic wallet fixture must already be copied into the run's
# isolated XDG_CONFIG_HOME/XDG_DATA_HOME before dbus-run-session starts.
# Retain ownership of D-Bus-activated daemons even if they daemonize/reparent.
# The D-Bus helper proves service ownership; recheck private /proc identity here
# and record start ticks for the existing Bash cleanup's PID-reuse guard.
finite_wallet_record_services() {
  local out=$1 prefix=$2
  "${NODE:-node}" - "$out" "$prefix" <<'NODE'
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const [out,prefix]=process.argv.slice(2),uid=process.getuid();
assert.match(prefix,/^finite-[a-z0-9-]+$/);
const privateDir=directory=>{const s=fs.lstatSync(directory);assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===uid&&(s.mode&0o077)===0,'wallet ownership directory is not private');};
privateDir(out);
const config=fs.realpathSync(process.env.XDG_CONFIG_HOME),data=fs.realpathSync(process.env.XDG_DATA_HOME),runtime=fs.realpathSync(process.env.XDG_RUNTIME_DIR),cache=fs.realpathSync(process.env.XDG_CACHE_HOME);
const services=path.join(process.env.ROOT,'keyrings',prefix);
assert.equal(config,path.join(services,'config'));assert.equal(data,path.join(services,'data'));assert.equal(runtime,path.join(services,'runtime'));assert.equal(cache,path.join(services,'cache'));
privateDir(services);privateDir(runtime);
// Copied synthetic config/data may preserve 0755. Their exact unsymlinked
// parent is 0700; prohibit external writes and retain XDG's private runtime.
for(const directory of [config,data,cache]){const s=fs.lstatSync(directory);assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===uid&&(s.mode&0o022)===0,'wallet child directory is not protected by the private parent');}
assert.ok(process.env.DBUS_SESSION_BUS_ADDRESS,'private session bus missing');
const meta=path.join(out,'wallet-preflight.json'),ms=fs.lstatSync(meta);
assert.ok(ms.isFile()&&!ms.isSymbolicLink()&&ms.uid===uid&&(ms.mode&0o077)===0,'wallet service proof is not private');
const receipt=JSON.parse(fs.readFileSync(meta,'utf8'));
assert.equal(receipt.mode,'unlock');assert.ok(Array.isArray(receipt.services));
const expected=new Map([['org.kde.kwalletd6','/usr/bin/kwalletd6'],['org.kde.ksecretd','/usr/bin/ksecretd'],['org.freedesktop.secrets','/usr/bin/ksecretd']]);
assert.deepEqual(receipt.services.map(s=>s.service).sort(),[...expected.keys()].sort(),'wallet service owner coverage differs');
const starts=new Map(),rows=[];
const tick=pid=>{const stat=fs.readFileSync(`/proc/${pid}/stat`,'utf8'),tail=stat.slice(stat.lastIndexOf(') ')+2).trim().split(/\s+/);assert.match(tail[19],/^\d+$/);return tail[19];};
for(const owner of receipt.services){
 assert.equal(owner.isolated,true);assert.ok(Number.isSafeInteger(owner.pid)&&owner.pid>1);
 const pid=owner.pid,start=tick(pid),proc=`/proc/${pid}`;
 assert.equal(fs.statSync(proc).uid,uid,'wallet service UID differs');
 assert.equal(fs.readlinkSync(proc+'/exe'),expected.get(owner.service),'wallet service executable differs');
 const env=fs.readFileSync(proc+'/environ').toString().split('\0');
 for(const [key,value]of Object.entries({XDG_CONFIG_HOME:config,XDG_DATA_HOME:data,XDG_RUNTIME_DIR:runtime,XDG_CACHE_HOME:cache,DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS}))assert.ok(env.includes(key+'='+value),'wallet service private environment differs: '+key);
 assert.equal(tick(pid),start,'wallet service process changed during verification');
 if(starts.has(pid)){assert.equal(starts.get(pid),start);continue;}starts.set(pid,start);rows.push(`${pid}\t${start}\t${prefix}-services-wallet\n`);
}
const file=path.join(out,'service-processes.tsv');
if(fs.existsSync(file)){const s=fs.lstatSync(file);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.uid===uid&&(s.mode&0o077)===0,'service ownership receipt is not private');}
// One append after every owner is authenticated: never retain partial proof.
const fd=fs.openSync(file,fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
try{fs.writeFileSync(fd,rows.join(''));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
NODE
}

finite_wallet_setup() {
  local root=$1 out=$2 binary="$1/run/finite-wallet-unlock" unlock_status=0 receipt_status=0
  export YAOS_BENCH_KEYRING_ISOLATED=0
  for tool in c++ pkg-config; do
    command -v "$tool" >/dev/null || { printf 'Missing wallet prerequisite: %s\n' "$tool" >&2; return 1; }
  done
  c++ -std=c++17 -O2 -fPIC -pie "$REPO/e2e/obsidian/finite-wallet-unlock.cpp" -o "$binary" \
    $(pkg-config --cflags --libs Qt6Core Qt6DBus Qt6Network) > "$out/wallet-build.log" 2>&1 || return 1
  "$binary" unlock "$root" "$out/wallet-preflight.json" > "$out/wallet-unlock.log" 2>&1 || unlock_status=$?
  finite_wallet_record_services "$out" "$PREFIX" > "$out/wallet-ownership.log" 2>&1 || receipt_status=$?
  ((unlock_status == 0 && receipt_status == 0)) || return 1
  export YAOS_FINITE_WALLET_HELPER="$binary"
  export YAOS_BENCH_KEYRING_ISOLATED=1
}

# Read-only prerequisite check before each encrypted-backend case. Never starts
# or unlocks a daemon again, and never downgrades to basic storage.
finite_wallet_verify() {
  [[ ${YAOS_BENCH_KEYRING_ISOLATED:-0} == 1 && -x ${YAOS_FINITE_WALLET_HELPER:-} ]] || return 1
  "$YAOS_FINITE_WALLET_HELPER" verify "$ROOT" "$1"
}
export -f finite_wallet_setup finite_wallet_verify
