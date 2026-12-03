// The real-Obsidian bench: isolated Obsidian instances ("devices"), each with its own --user-data-dir profile
// (its own IndexedDB, localStorage, safeStorage), its own vault folder and its own CDP port. Never the owner's
// profile. Everything lives under ~/yaos-bench.
//
//   node e2e/obsidian/bench.mjs up <name> --port 9301 [--from <vault dir>|--empty] [--build <plugin dir>] [--asar 1.14.5]
//   node e2e/obsidian/bench.mjs down <name>
//   node e2e/obsidian/bench.mjs create-vault <name> --relay <url> [--vault-name n]   (E2EE on; keys under ~/yaos-bench/keys)
//   node e2e/obsidian/bench.mjs pair <from> <to>                                      (setup link from `from`, opened on `to`)
//
// macOS (the laptop) and Linux (the bench boxes: Xvfb on :99 unless DISPLAY is set). OBSIDIAN_APP overrides the app.
import { appendFileSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, chmodSync, closeSync, fsyncSync, lstatSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { connect } from "./cdp.mjs";
import { clickDomNode, obsidian, sleep } from "./ui.mjs";
import { deviceRuntimeDirectory } from './bench-runtime.mjs';

export const ROOT = join(homedir(), "yaos-bench");
// Where Obsidian lives per platform. App versions come only from the bench's own files, never the owner's profile.
// Linux (the bench boxes): the tarball install under /opt/obsidian, run without
// the Chromium sandbox (no user namespaces in the container) and without /dev/shm (64 MB in the container) on the Xvfb
// display.
const PLATFORMS = {
	darwin: { app: "/Applications/Obsidian.app/Contents/MacOS/Obsidian", args: [], env: {} },
	// Force X11 and software rendering: the KDE host uses Wayland, and Xvfb has no hardware GPU (1.15's Electron
	// otherwise aborts with "GPU process isn't usable"). The mutation check calibrates against these same flags.
	linux: { app: "/opt/obsidian/obsidian", args: ["--no-sandbox", "--disable-dev-shm-usage", "--ozone-platform=x11", "--disable-gpu"], env: { DISPLAY: process.env.DISPLAY ?? ":99" } },
};
const PLATFORM = PLATFORMS[process.platform];
if (!PLATFORM) throw new Error(`bench: no Obsidian layout for ${process.platform}`);
/**
 * The environment of a device's processes. A second launch of Obsidian (how the OS hands it an obsidian:// link) passes
 * its argv to the running instance over one socket per user, not per profile: $XDG_RUNTIME_DIR/.obsidian-cli.sock on
 * Linux (else ~/.obsidian-cli.sock), and every instance that quits deletes it. Each device gets its own runtime dir,
 * so a link reaches that device and another device's quit cannot break it.
 */
function deviceEnv(name) {
	const env = { ...process.env, ...PLATFORM.env };
	for (const key of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "YAOS_GITHUB_DBUS_ADDRESS"]) delete env[key];
	if (process.platform === "linux") {
		env.XDG_RUNTIME_DIR = deviceRuntimeDirectory(name,{benchRoot:ROOT});
		for (const [key, dir] of Object.entries({ XDG_DATA_HOME: "data", XDG_CONFIG_HOME: "config", XDG_CACHE_HOME: "cache" })) {
			env[key] = join(ROOT, "xdg", name, dir);
			mkdirSync(env[key], { recursive: true, mode: 0o700 });
		}
	}
	return env;
}
const OB_APP = process.env.OBSIDIAN_APP ?? PLATFORM.app;
const KEYS = join(ROOT, "keys");

const devFile = (name) => join(ROOT, "devices", `${name}.json`);
export function device(name) { return JSON.parse(readFileSync(devFile(name), "utf8")); }

function setupOutputDirectory(){
	const index=process.argv.indexOf('--out');
	const output=process.env.YAOS_FINITE_PID_FILE?dirname(process.env.YAOS_FINITE_PID_FILE):index>=0?process.argv[index+1]:null;
	return output&&resolve(output).startsWith(join(ROOT,'results')+'/')?resolve(output):null;
}
function setupRecordDirectory(){
	if(process.env.YAOS_RECORD_DIR)return process.env.YAOS_RECORD_DIR;
	const output=setupOutputDirectory();
	if(!output)return undefined;
	const directory=join(output,'recordings');mkdirSync(directory,{recursive:true,mode:0o700});return directory;
}
async function captureSetupFailure(name,c,error){
	const output=setupOutputDirectory();if(!output)return;
	const directory=join(output,'setup-failures');mkdirSync(directory,{recursive:true,mode:0o700});
	const report={name,error:String(error?.message??error),at:new Date().toISOString()};
	try{report.dom=await c.evaluate(`(()=>({focused:document.hasFocus(),active:{tag:document.activeElement?.tagName,classes:document.activeElement?.className},modals:[...document.querySelectorAll('.modal')].map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return{classes:el.className,role:el.getAttribute('role'),rect:{x:r.x,y:r.y,width:r.width,height:r.height},display:s.display,visibility:s.visibility,zIndex:s.zIndex,controls:[...el.querySelectorAll('button,[role="button"],.modal-header-button,.modal-close-button,.clickable-icon')].map(control=>({tag:control.tagName,classes:control.className,role:control.getAttribute('role'),icons:[...control.querySelectorAll('svg')].map(icon=>icon.getAttribute('class'))}))}})}))()`,{timeoutMs:1000});}catch{report.domUnavailable=true}
	try{const png=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false},undefined,{timeoutMs:3000});writeFileSync(join(directory,name+'.png'),Buffer.from(png.data,'base64'),{mode:0o600});}catch{report.screenshotUnavailable=true}
	writeFileSync(join(directory,name+'.json'),JSON.stringify(report,null,2),{mode:0o600});
}
export async function withSetupConnection(name,c,action){
	try{return await action();}
	catch(error){try{await captureSetupFailure(name,c,error)}catch{/* retain the original failure */}throw error;}
	finally{c.close();}
}

// Observe modal order rather than sending Escape to an unknown keyboard scope.
// Each recognized modal receives one native action, then only passive polling.
export async function settleSetupModals(c,{onlyWelcome=false,trustOnly=false,timeoutMs=15000,click=clickDomNode}={}){
	const deadline=Date.now()+timeoutMs,closed=[];
	for(;;){
		const state=await c.evaluate(`(()=>{
			const visible=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};
			const modals=[...document.querySelectorAll('.modal')].filter(visible).map((el,index)=>({el,index,z:parseInt(getComputedStyle(el.closest('.modal-container')??el).zIndex)||0})).sort((a,b)=>a.z-b.z||a.index-b.index);
			const el=modals.at(-1)?.el;if(!el)return{ready:!!window.app?.workspace?.layoutReady};
			const trust=[...el.querySelectorAll('button')].some(b=>b.innerText.trim()==='Trust author and enable plugins');
			const kind=trust?'trust':el.matches('.mod-settings')||!!el.querySelector('.mod-settings')?'settings':el.innerText.startsWith('Welcome to Excalidraw')?'welcome':'unknown';
			window.__yaosSetupModalSequence??=0;
			if(!el.dataset.yaosSetupModal)el.dataset.yaosSetupModal=String(++window.__yaosSetupModalSequence);
			return{kind,id:el.dataset.yaosSetupModal,ready:!!window.app?.workspace?.layoutReady};
		})()`);
		if(!state.kind){if(onlyWelcome||state.ready)return closed;if(Date.now()>deadline)throw new Error('workspace did not become ready during native setup');await sleep(100);continue;}
		if(onlyWelcome&&state.kind!=='welcome')return closed;
		if(state.kind==='unknown')throw new Error('unrecognized topmost setup modal');
		if(trustOnly&&state.kind!=='trust'){
			if(state.ready)return closed;
			if(Date.now()>deadline)throw new Error('workspace did not become ready behind recognized setup modal');
			await sleep(100);continue;
		}
		await c.send('Page.bringToFront');
		const modal=`document.querySelector('.modal[data-yaos-setup-modal="${state.id}"]')`;
		const target=state.kind==='trust'?`Array.from((${modal})?.querySelectorAll('button')??[]).find(b=>b.innerText.trim()==='Trust author and enable plugins')`:state.kind==='welcome'?`Array.from((${modal})?.querySelectorAll('button')??[]).find(b=>b.innerText.trim()==='Close')`:`Array.from((${modal})?.querySelectorAll('.modal-close-button,.modal-header-button')??[]).find(control=>control.matches('.modal-close-button')||!!control.querySelector('svg.lucide-x'))`;
		await click(c,target,{allowDetachOnPress:true});
		const closeDeadline=Date.now()+5000;
		while(await c.evaluate(`!!(${modal})`)){if(Date.now()>closeDeadline)throw new Error('setup '+state.kind+' modal remained after its single native close action');await sleep(100);}
		closed.push(state.kind);
		if(Date.now()>deadline)throw new Error('native setup modal sequence exceeded its deadline');
	}
}
async function dismissBenchOnboarding(c){
	const closed=await settleSetupModals(c,{onlyWelcome:true});
	return closed.map(()=>'Welcome to Excalidraw');
}

function requireBenchKeyring() {
	if (process.env.YAOS_BENCH_KEYRING_ISOLATED !== "1") throw new Error("kwallet6 requires a separately isolated daemon and bus");
	// GetConnectionUnixProcessID does not activate a missing service. Never let Electron activate a daemon
	// with the desktop's default storage paths merely because its bus is private.
	const services = ["org.kde.kwalletd6", "org.kde.ksecretd", "org.freedesktop.secrets"];
	for (const service of services) {
		const pid = execFileSync("qdbus6", ["org.freedesktop.DBus", "/", "org.freedesktop.DBus.GetConnectionUnixProcessID", service], { encoding: "utf8" }).trim();
		if (!/^[1-9][0-9]*$/.test(pid)) throw new Error("cannot verify the bench wallet daemon");
		const env = Object.fromEntries(readFileSync(`/proc/${pid}/environ`, "utf8").split(String.fromCharCode(0)).map(s => { const i = s.indexOf("="); return [s.slice(0, i), s.slice(i + 1)]; }));
		for (const key of ["XDG_DATA_HOME", "XDG_CONFIG_HOME"]) if (!env[key]?.startsWith(`${ROOT}/keyrings/`)) throw new Error(`wallet daemon ${key} is not isolated under bench/keyrings`);
	}
}

async function waitPage(port, timeoutMs = 30_000) {
	const end = Date.now() + timeoutMs;
	for (;;) {
		try {
			const r = await fetch(`http://127.0.0.1:${port}/json/list`);
			const t = await r.json();
			if (t.some((x) => x.type === "page" && x.url.startsWith("app://obsidian.md"))) return;
		} catch { /* not up yet */ }
		if (Date.now() > end) throw new Error(`no Obsidian page on port ${port}`);
		await sleep(300);
	}
}

/** Main-process requestUrl uses Electron net.request, outside page CDP Network.
 * The CLI bootstrap log is auxiliary: pinned Obsidian did not reliably include
 * requests in it. The awaited session.netLog API below establishes the primary
 * boundary before setup actions. Both use default credential-redacted metadata
 * (never includeSensitive/everything). Logs remain private bench evidence.
 * https://www.electronjs.org/docs/latest/api/net-log
 */
function prepareNativeNetLog(name) {
 if (!process.env.YAOS_RECORD_DIR) return null;
 const recording = resolve(process.env.YAOS_RECORD_DIR);
 if (!recording.startsWith(join(ROOT, "results") + "/")) throw new Error("native network recording must be under bench results");
 const directory = join(recording, "native-network");
 mkdirSync(directory, { recursive: true, mode: 0o700 });
 if (!lstatSync(directory).isDirectory() || lstatSync(directory).isSymbolicLink() || (lstatSync(directory).mode & 0o077)) throw new Error("native network recording directory must be private");
 const stem = join(directory, name + "-" + randomUUID());
 const logPath = stem + ".api.netlog.json", bootstrapLogPath = stem + ".boot.netlog.json";
 for (const path of [logPath, bootstrapLogPath]) {
  const fd = openSync(path, "wx", 0o600);
  try { fsyncSync(fd); } finally { closeSync(fd); }
 }
 const dirFd = openSync(directory, "r");
 try { fsyncSync(dirFd); } finally { closeSync(dirFd); }
 return { schema: 2, logPath, bootstrapLogPath, captureMode: "default", captureBoundary: "native-bridge-ready-before-setup-actions", capture: "awaited defaultSession.netLog; CLI bootstrap auxiliary only", mayBePartialAfterCrash: true };
}

/** Setup only: verify the native requestUrl and renderer sessions use the bench
 * proxy. Repair a wrong route only on fresh up, before trust/pairing. Relaunch
 * verifies without adding a network reset to the scenario.
 */
export async function configureNativeNetwork(name, c, { fresh = false } = {}) {
 const d = device(name);
 if (!d.proxy && !d.nativeNetLog) return null;
 const deadline=performance.now()+30_000;
 while(!(await c.evaluate(`!!window.require?.('electron')?.remote?.session?.defaultSession`).catch(()=>false))){
  if(performance.now()>deadline)throw new Error('native network bridge did not initialize');
  await sleep(50);
 }
 const expected = d.proxy ? "PROXY 127.0.0.1:" + d.proxy : null;
 const configuration = { name, profile: d.profile, expected, proxy: d.proxy, fresh, nativeNetLog: d.nativeNetLog ?? null };
 const state = await c.evaluate(`(async () => {
  const config = ${JSON.stringify(configuration)}, remote = window.require('electron').remote;
  const actualProfile = remote.process.argv.find(a => a.startsWith('--user-data-dir='));
  if (actualProfile !== '--user-data-dir=' + config.profile) throw new Error('native network setup profile mismatch');
  const defaults = remote.session.defaultSession, renderer = remote.getCurrentWebContents().session;
  const netLogSwitch = remote.app.commandLine.getSwitchValue('log-net-log');
  let primaryCaptureActive = false, primaryCaptureReused = false, primaryCaptureStartedAtMs = null;
  if (config.nativeNetLog) {
   if (netLogSwitch !== config.nativeNetLog.bootstrapLogPath) throw new Error('native bootstrap network recording was not configured at launch');
   const logger = defaults.netLog;
   const known = window.__yaosBenchPrimaryNetLog;
   if (known?.path === config.nativeNetLog.logPath && logger.currentlyLogging) {
    primaryCaptureReused = true;
    primaryCaptureStartedAtMs = known.startedAtMs;
   } else {
    if (known) throw new Error('native primary network capture stopped or its identity changed');
    if (logger.currentlyLogging) await logger.stopLogging();
    await logger.startLogging(config.nativeNetLog.logPath, { captureMode: 'default' });
    primaryCaptureStartedAtMs = performance.now();
    window.__yaosBenchPrimaryNetLog = { path: config.nativeNetLog.logPath, startedAtMs: primaryCaptureStartedAtMs };
   }
   primaryCaptureActive = logger.currentlyLogging;
   if (!primaryCaptureActive) throw new Error('native primary network recording did not start');
  }
  const testUrl = 'https://yaos-relay2-obsidian-bench.kavinsood.workers.dev/api/capabilities';
  const before = { main: await defaults.resolveProxy(testUrl), renderer: await renderer.resolveProxy(testUrl) };
  let repaired = false;
  if (config.expected && (before.main !== config.expected || before.renderer !== config.expected)) {
   if (!config.fresh) throw new Error('native proxy route changed after relaunch');
   for (const session of new Set([defaults, renderer])) {
    if (await session.resolveProxy(testUrl) === config.expected) continue;
    await session.setProxy({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:' + config.proxy });
    await session.closeAllConnections();
    repaired = true;
   }
  }
  const after = { main: await defaults.resolveProxy(testUrl), renderer: await renderer.resolveProxy(testUrl) };
  if (config.expected && (after.main !== config.expected || after.renderer !== config.expected)) throw new Error('native proxy setup did not select the isolated bench proxy');
  return { schema: 1, pid: remote.process.pid, electron: remote.process.versions.electron, userData: remote.app.getPath('userData'), defaultSessionStoragePath: defaults.storagePath ?? null, rendererSessionStoragePath: renderer.storagePath ?? null, before, after, repaired, netLogSwitch, primaryCaptureActive, primaryCaptureReused, primaryCaptureStartedAtMs, captureBoundary: config.nativeNetLog?.captureBoundary ?? null, captureMode: 'default', nativeRequestUrl: 'main-process Electron net.request' };
 })()`);
 if (d.nativeNetLog) {
  if ([d.nativeNetLog.logPath, d.nativeNetLog.bootstrapLogPath].some(path => (lstatSync(path).mode & 0o077) !== 0)) throw new Error("native netLog lost private permissions");
  writeFileSync(d.nativeNetLog.logPath + ".configuration.json", JSON.stringify({ ...configuration, observed: state }, null, 2), { mode: 0o600 });
 }
 return state;
}

/** Connects the ui driver to a bench device (by its port). */
export async function drive(name) {
	const o = await obsidian("", { port: device(name).port, recordDir: setupRecordDirectory() });
	try{await dismissBenchOnboarding(o.c);return o;}
	catch(error){try{await captureSetupFailure(name,o.c,error)}catch{/* retain the original failure */}finally{o.close()}throw error;}
}

export async function up(name, { port, from, empty, build, asar = "1.14.5", proxy = null, passwordStore = "basic" }) {
	if (!port) throw new Error("--port required");
	if (process.platform === "linux" && !["basic", "kwallet6"].includes(passwordStore)) throw new Error("bench password store must be explicit: basic or kwallet6");
	if (process.platform === "linux" && passwordStore === "kwallet6") requireBenchKeyring();
	const profile = join(ROOT, "profiles", name);
	const vault = join(ROOT, "vaults", name);
	await down(name).catch(() => {});
	rmSync(profile, { recursive: true, force: true });
	rmSync(vault, { recursive: true, force: true });
	mkdirSync(profile, { recursive: true });
	mkdirSync(join(ROOT, "devices"), { recursive: true });
	if (from) cpSync(from, vault, { recursive: true });
	else if (empty) mkdirSync(join(vault, ".obsidian"), { recursive: true });
	else throw new Error("--from <dir> or --empty");
	if (build) {
		const dst = join(vault, ".obsidian", "plugins", "yaos");
		mkdirSync(dst, { recursive: true });
		for (const f of ["main.js", "manifest.json"]) cpSync(join(build, f), join(dst, f));
		const cpj = join(vault, ".obsidian", "community-plugins.json");
		const list = existsSync(cpj) ? JSON.parse(readFileSync(cpj, "utf8")) : [];
		if (!list.includes("yaos")) list.push("yaos");
		writeFileSync(cpj, JSON.stringify(list, null, 2));
	}
	if (asar) {
		// An app version other than the installer's is an obsidian-<v>.asar in the bench profile, copied from the
		// bench's asar directory or next to its app binary. The owner's profile is never a source.
		const file = `obsidian-${asar}.asar`;
		const a = [join(ROOT, "asar", file), join(dirname(OB_APP), file)].find((p) => existsSync(p));
		if (a) cpSync(a, join(profile, file));
	}
	const id = Buffer.from(name).toString("hex").padEnd(16, "0").slice(0, 16);
	// updateDisabled: the updater must not swap the app version under a run.
	writeFileSync(join(profile, "obsidian.json"), JSON.stringify({ vaults: { [id]: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true }));
	const log = join(ROOT, "profiles", `${name}.log`);
	writeFileSync(devFile(name), JSON.stringify({ name, port, profile, vault, log, pid: 0, build: build ?? null, asar, proxy, passwordStore }, null, 1));
	launch(name);
	await waitPage(port);
	const c = await connect({ port, recordDir: setupRecordDirectory() });
	return withSetupConnection(name,c,async()=>{
	const closedSetupModals=await settleSetupModals(c,{trustOnly:true});
	const info = await c.evaluate(`(async () => { await new Promise(r => setTimeout(r, 1500)); return { modals: [...document.querySelectorAll(".modal-container")].map(m => m.innerText.slice(0, 80)), installer: window.require("electron").ipcRenderer.sendSync("version"), app: document.title.match(/Obsidian v?([0-9.]+)/)?.[1] ?? null, plugins: Object.keys(app.plugins.plugins), status: document.querySelector(".status-bar")?.innerText ?? "" }; })()`);
	const enabledPath = join(vault, ".obsidian", "community-plugins.json");
	const expectedPlugins = existsSync(enabledPath) ? JSON.parse(readFileSync(enabledPath, "utf8")) : [];
	for (let i = 0; i < 150 && expectedPlugins.some((id) => !info.plugins.includes(id)); i++) {
		await sleep(200);
		info.plugins = await c.evaluate("Object.keys(app.plugins.plugins)");
	}
	const missingPlugins = expectedPlugins.filter((id) => !info.plugins.includes(id));
	closedSetupModals.push(...await settleSetupModals(c));
	info.dismissedOnboarding = closedSetupModals.filter(kind=>kind==='welcome').map(()=>'Welcome to Excalidraw');
	info.modals = await c.evaluate('[...document.querySelectorAll(".modal-container")].map(m => m.innerText.slice(0, 80))');
	info.pluginVersions = await c.evaluate("Object.fromEntries(Object.entries(app.plugins.plugins).map(([id, plugin]) => [id, plugin.manifest.version]))");
	await configureNativeNetwork(name, c, { fresh: true });
	if (process.platform === "linux") {
		info.passwordStore = await c.evaluate("window.require('electron').remote.safeStorage.getSelectedStorageBackend()");
		info.encryptionAvailable = await c.evaluate("window.require('electron').remote.safeStorage.isEncryptionAvailable()");
		const expectedStore = passwordStore === "basic" ? "basic_text" : "kwallet6";
		if (info.passwordStore !== expectedStore) throw new Error(`${name}: expected password store ${expectedStore}, observed ${info.passwordStore}`);
		if (passwordStore === "kwallet6" && info.encryptionAvailable !== true) throw new Error(`${name}: encrypted wallet storage is unavailable`);
		info.xdgPaths = await c.evaluate("Object.fromEntries(['XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_RUNTIME_DIR'].map(k => [k, window.require('electron').remote.process.env[k]]))");
		for (const [key, dir] of Object.entries({ XDG_DATA_HOME: "data", XDG_CONFIG_HOME: "config", XDG_CACHE_HOME: "cache", XDG_RUNTIME_DIR: null })) {
			const expected = dir === null ? deviceRuntimeDirectory(name,{benchRoot:ROOT}) : join(ROOT, "xdg", name, dir);
			if (info.xdgPaths[key] !== expected) throw new Error(`${name}: ${key} escaped bench isolation`);
		}
	}
	if (missingPlugins.length) throw new Error(`${name}: requested plugins did not load: ${missingPlugins.join(", ")}`);
	// The matrix needs the version it asked for, not whatever the installer ships.
	if (asar && info.app !== asar) throw new Error(`${name}: asked for Obsidian ${asar}, running ${info.app} (no obsidian-${asar}.asar found)`);
	info.trustDialog = closedSetupModals.includes('trust');
	console.log(JSON.stringify({ name, port, vault, ...info }));
	return info;
	});
}

/** Starts the device's app on its existing profile and vault (up's first launch, and relaunch after a quit or kill). */
function finiteMarkerArgs() {
	const marker = process.env.YAOS_FINITE_CASE;
	if (!marker) return [];
	if (!/^[a-z0-9][a-z0-9-]*$/.test(marker)) throw new Error('invalid finite case marker');
	return [`--yaos-finite-marker=${marker}`];
}
function recordFiniteLaunch(child, name) {
	const file = process.env.YAOS_FINITE_PID_FILE;
	if (!file) return;
	if (!resolve(file).startsWith(join(ROOT, 'results') + '/') || !name.startsWith(process.env.YAOS_FINITE_CASE + '-')) throw new Error('finite PID receipt escaped its case');
	try {
		const stat = readFileSync(`/proc/${child.pid}/stat`, 'utf8');
		const startTicks = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)[19];
		appendFileSync(file, `${child.pid}\t${startTicks}\t${name}\n`, { mode: 0o600 });
	} catch (error) { if (error.code !== 'ENOENT') throw error; }
}
export function launch(name) {
	const d = device(name);
	const nativeNetLog = prepareNativeNetLog(name);
	const args = [...PLATFORM.args, ...finiteMarkerArgs(), `--user-data-dir=${d.profile}`, `--remote-debugging-port=${d.port}`];
	if (process.platform === "linux") {
		if (!["basic", "kwallet6"].includes(d.passwordStore)) throw new Error("legacy bench profile lacks an explicit password store; create a fresh isolated profile");
		if (d.passwordStore === "kwallet6") requireBenchKeyring();
		args.push(`--password-store=${d.passwordStore}`);
	}
	// proxy: every connection of the app goes through this local proxy (netproxy.mjs), which is how the harness cuts a device's network.
	if (d.proxy) args.push(`--proxy-server=http://127.0.0.1:${d.proxy}`);
	if (nativeNetLog) args.push(`--log-net-log=${nativeNetLog.bootstrapLogPath}`);
	if (nativeNetLog) writeFileSync(nativeNetLog.logPath + ".launch.json", JSON.stringify({ ...nativeNetLog, device: name, app: OB_APP, args }, null, 2), { mode: 0o600 });
	const child = spawn(OB_APP, args, { detached: true, stdio: ["ignore", openSync(d.log, "a"), openSync(d.log, "a")], env: deviceEnv(name) });
	recordFiniteLaunch(child, name);
	child.unref();
	writeFileSync(devFile(name), JSON.stringify({ ...d, pid: child.pid, nativeNetLog, runtimeDir:process.platform==='linux'?deviceRuntimeDirectory(name,{benchRoot:ROOT}):null }, null, 1));
}

/** The pids of every process of the device's profile. */
function pidsOf(name) {
	const pattern = `--user-data-dir=${device(name).profile}( |$)`;
	try { return execFileSync("pgrep", ["-f", "--", pattern], { encoding: "utf8" }).trim().split("\n").filter(Boolean).map(Number); } catch { return []; }
}

/** kill -9 on every process of the device: the app dies mid-whatever, with nothing saved or flushed. */
export async function kill9(name) {
	for (const p of pidsOf(name)) { try { process.kill(p, "SIGKILL"); } catch { /* gone */ } }
	for (let i = 0; i < 50 && pidsOf(name).length; i++) await sleep(100);
}

/** Starts a killed or quit device again on the same profile and vault, and waits until its workspace is ready. */
export async function relaunch(name) {
	// A closed debugger port does not prove Electron finished its quit tasks, profile writes and lock release.
	// Starting the next instance while the old profile is still shutting down can lose the restored workspace.
	const deadline = performance.now() + 30_000;
	while (pidsOf(name).length) {
		if (performance.now() > deadline) throw new Error(`${name}: processes still alive after quit: ${pidsOf(name).join(",")}`);
		await sleep(50);
	}
	launch(name);
	const port = device(name).port;
	await waitPage(port);
	const c = await connect({ port, recordDir: setupRecordDirectory() });
	return withSetupConnection(name,c,async()=>{
		await configureNativeNetwork(name, c);
		let ready = false;
		for (let i = 0; i < 100; i++) {
			if (await c.evaluate(`!!window.app?.workspace?.layoutReady`).catch(() => false)) { ready = true; break; }
			await sleep(300);
		}
		if (!ready) throw new Error(`${name}: workspace did not become ready after relaunch`);
	});
}

export async function down(name) {
	if (!existsSync(devFile(name))) return;
	const d = device(name);
	// Every process of this profile (pgrep -f matches an extended regex against the command line; ( |$): not t10 for t1).
	const pattern = `--user-data-dir=${d.profile}( |$)`;
	let pids = [];
	try {
		pids = execFileSync("pgrep", ["-f", "--", pattern], { encoding: "utf8" }).trim().split("\n").filter(Boolean).map(Number);
	} catch { /* none */ }
	for (const p of pids) { try { process.kill(p, "SIGTERM"); } catch { /* gone */ } }
	for (let i = 0; i < 50; i++) {
		try { execFileSync("pgrep", ["-f", "--", pattern]); } catch { return; }
		await sleep(200);
	}
	for (const p of pids) { try { process.kill(p, "SIGKILL"); } catch { /* gone */ } }
}

function saveSecret(file, value) {
	mkdirSync(KEYS, { recursive: true, mode: 0o700 });
	writeFileSync(join(KEYS, file), value + "\n", { mode: 0o600 });
	chmodSync(join(KEYS, file), 0o600);
}
const hostKey = (url) => new URL(url).host;

/** "YAOS: Create a new vault" on device `name`, through the modal, with E2EE on. Claims the relay if unclaimed. */
export async function createVault(name, { relay, vaultName = name }) {
	const o = await drive(name);
	try {
		await o.palette("YAOS: Create a new vault");
		await o.find(".modal", "Server URL");
		await o.click(".modal input[type=text]");
		await o.insertText(relay);
		await o.click(".modal button", "Continue");
		// The server step (the first step's own description also says "is not set up yet").
		const m = await waitModalText(o, ["is not set up yet. YAOS made an operator key", "is set up. Enter its operator key"]);
		const keyFile = `operator-${hostKey(relay)}`;
		if (m.includes("is not set up yet. YAOS made an operator key")) {
			const key = await o.ev(`document.querySelector(".yaos-operator-key")?.innerText.trim()`);
			saveSecret(keyFile, key);
			await o.click(".modal .mod-toggle .checkbox-container");
		} else {
			const key = readFileSync(join(KEYS, keyFile), "utf8").trim();
			await o.click(".modal input[placeholder='Operator key']");
			await o.insertText(key);
			await setInputByName(o, "Vault name", vaultName);
		}
		await setInputByName(o, "Device name", name);
		await o.click(".modal button.mod-cta");
		await waitModalText(o, ["Choose how it syncs"], 120_000);
		await o.click(".modal *", "End-to-end encryption: On (recommended)");
		await o.click(".modal button", "Continue");
		await o.find(".yaos-recovery-key-text");
		const rk = await o.ev(`document.querySelector(".yaos-recovery-key-text").innerText.trim()`);
		saveSecret(`recovery-${hostKey(relay)}-${vaultName}`, rk);
		await o.click(".yaos-recovery-key-modal button.mod-cta", "I saved it");
		const groups = rk.replace(/^YAOS-RK1-/, "").split("-");
		const ask = await waitModalText(o, ["type group"]);
		const nums = [...ask.matchAll(/group (\d+)/g)].map((x) => Number(x[1]));
		await o.click(".yaos-recovery-key-modal input");
		await o.insertText(groups[nums[0] - 1]);
		await o.press("Tab");
		await o.insertText(groups[nums[1] - 1]);
		await o.click(".yaos-recovery-key-modal button", "Turn on encryption");
		await waitStatus(o, (s) => /YAOS: (synced|syncing)/.test(s), 120_000);
		return { recoveryKey: `recovery-${hostKey(relay)}-${vaultName}` };
	} finally { o.close(); }
}

/** Pairs device `to` with `from`'s vault: a setup link minted on `from` ("Pair another device"), opened on `to`. */
export async function pair(from, to) {
	const a = await drive(from);
	let link;
	try {
		await a.palette("YAOS: Pair another device");
		await a.find(".modal", "Copy setup link", { timeoutMs: 30_000 });
		// The link is what the button puts on the clipboard: record writeText (setup), then press the button.
		await a.ev(`(() => { const orig = navigator.clipboard.writeText.bind(navigator.clipboard); window.__yaosCopied = null; navigator.clipboard.writeText = async (t) => { window.__yaosCopied = t; navigator.clipboard.writeText = orig; return orig(t).catch(() => {}); }; })()`);
		await a.click(".modal button", "Copy setup link");
		for (let i = 0; i < 50 && !link; i++) { link = await a.ev("window.__yaosCopied"); if (!link) await sleep(100); }
		await a.press("Escape");
	} finally { a.close(); }
	if (!link) throw new Error("no setup link");
	// The link opened on `to` the way the OS opens it (openLink), with `to`'s window in front (drive).
	const b = await drive(to);
	try {
		await waitCliSocket(to);
		const handoff=openLink(to, link);
		await Promise.race([b.find(".modal", "Device name", { timeoutMs: 15_000 }),handoff.failure]);
		await setInputByName(b, "Device name", to);
		await b.click(".modal button.mod-cta");
		await waitStatus(b, (s) => /YAOS: synced/.test(s), 300_000);
	} finally { b.close(); }
	return { link: link.replace(/([?&](pairingCode|code|key|secret)=)[^&]+/g, "$1<redacted>") };
}

/**
 * Opens an obsidian:// link on a device the way the OS does (xdg-open, LaunchServices): the app binary run again with
 * the link and the device's profile and environment; the new process hands it to the running instance and exits.
 */
export function openLink(name, link) {
	const d = device(name);
	const output=setupOutputDirectory(),directory=output?join(output,'handoffs'):join(ROOT,'run','handoffs');
	mkdirSync(directory,{recursive:true,mode:0o700});
	const stem=join(directory,name+'-'+Date.now()),stderr=stem+'.stderr.log';
	const errorFd=openSync(stderr,'a',0o600);
	let child;
	try{child=spawn(OB_APP, [...PLATFORM.args, ...finiteMarkerArgs(), `--user-data-dir=${d.profile}`, link], { detached: true, stdio: ['ignore','ignore',errorFd], env: deviceEnv(name) });}
	finally{closeSync(errorFd)}
	recordFiniteLaunch(child, name);
	child.unref();
	const receipt={name,pid:child.pid,startedAt:new Date().toISOString(),stderr};
	const failure=new Promise((_,reject)=>{
		child.once('error',error=>{receipt.spawnError=error.code??'unknown';writeFileSync(stem+'.json',JSON.stringify(receipt,null,2),{mode:0o600});reject(new Error('native pairing handoff could not start ('+receipt.spawnError+'); see private handoff evidence'));});
		child.once('exit',(code,signal)=>{Object.assign(receipt,{exitCode:code,signal,finishedAt:new Date().toISOString()});writeFileSync(stem+'.json',JSON.stringify(receipt,null,2),{mode:0o600});if(code!==0)reject(new Error('native pairing handoff exited '+code+' ('+(signal??'no signal')+'); see private handoff evidence'));});
	});
	return {failure};
}

async function waitCliSocket(name,timeoutMs=5000){
	if(process.platform!=='linux')return;
	const socket=join(deviceRuntimeDirectory(name,{benchRoot:ROOT}),'.obsidian-cli.sock'),deadline=Date.now()+timeoutMs;
	for(;;){
		if(existsSync(socket)){const stat=lstatSync(socket);if(!stat.isSocket()||stat.uid!==process.getuid())throw new Error('native pairing socket is not an owned Unix socket');return;}
		if(Date.now()>deadline)throw new Error('native pairing CLI listener did not create its isolated socket');
		await sleep(50);
	}
}

async function setInputByName(o, settingName, value) {
	await o.clickNode(`Array.from(document.querySelectorAll('.modal .setting-item')).find(s=>s.querySelector('.setting-item-name')?.innerText.trim()===${JSON.stringify(settingName)})?.querySelector('input')`, { clickCount: 3 });
	await o.c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "a", code: "KeyA", modifiers: o.MOD, commands: ["selectAll"] });
	await o.c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: o.MOD });
	await o.insertText(value);
}

async function waitModalText(o, needles, timeoutMs = 60_000) {
	const end = Date.now() + timeoutMs;
	for (;;) {
		const t = await o.ev(`[...document.querySelectorAll(".modal")].map(m => m.innerText).join("\\n")`);
		if (needles.some((n) => t.includes(n))) return t;
		if (Date.now() > end) throw new Error(`modal never showed ${JSON.stringify(needles)}: ${t.slice(0, 300)}`);
		await sleep(250);
	}
}

export async function waitStatus(o, pred, timeoutMs = 60_000) {
	const end = Date.now() + timeoutMs;
	for (;;) {
		const s = (await o.ev(`document.querySelector(".status-bar")?.innerText ?? ""`)).replace(/\s+/g, " ");
		if (pred(s)) return s;
		if (Date.now() > end) throw new Error(`status never matched: ${s}`);
		await sleep(500);
	}
}

async function main() {
	const [cmd, name, name2] = process.argv.slice(2);
	const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
	if (cmd === "up") await up(name, { port: Number(arg("--port")), from: arg("--from"), empty: process.argv.includes("--empty"), build: arg("--build"), asar: arg("--asar", "1.14.5"), proxy: arg("--proxy") ? Number(arg("--proxy")) : null, passwordStore: arg("--password-store", "basic") });
	else if (cmd === "down") await down(name);
	else if (cmd === "create-vault") console.log(JSON.stringify(await createVault(name, { relay: arg("--relay"), vaultName: arg("--vault-name", name) })));
	else if (cmd === "pair") console.log(JSON.stringify(await pair(name, name2)));
	else { console.error("usage: see header"); process.exit(2); }
	process.exit(0);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
