// The real-Obsidian bench: isolated Obsidian instances ("devices"), each with its own --user-data-dir profile
// (its own IndexedDB, localStorage, safeStorage), its own vault folder and its own CDP port. Never the owner's
// profile. Everything lives under ~/yaos-bench.
//
//   node e2e/obsidian/bench.mjs up <name> --port 9301 [--from <vault dir>|--empty] [--build <plugin dir>] [--asar 1.14.5]
//   node e2e/obsidian/bench.mjs down <name>
//   node e2e/obsidian/bench.mjs create-vault <name> --relay <url> [--vault-name n]   (E2EE on; keys under ~/yaos-bench/keys)
//   node e2e/obsidian/bench.mjs pair <from> <to>                                      (setup link from `from`, entered on `to`)
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { connect } from "./cdp.mjs";
import { obsidian, sleep } from "./ui.mjs";

export const ROOT = join(homedir(), "yaos-bench");
const OB_APP = "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
const OWNER_PROFILE = join(homedir(), "Library/Application Support/obsidian");
const KEYS = join(ROOT, "keys");

const devFile = (name) => join(ROOT, "devices", `${name}.json`);
export function device(name) { return JSON.parse(readFileSync(devFile(name), "utf8")); }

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

/** Connects the ui driver to a bench device (by its port). */
export async function drive(name) {
	process.env.OBSIDIAN_CDP_PORT = String(device(name).port);
	const { connect: c2 } = await import("./cdp.mjs");
	void c2;
	return obsidian("");
}

export async function up(name, { port, from, empty, build, asar = "1.14.5" }) {
	if (!port) throw new Error("--port required");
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
		const a = join(OWNER_PROFILE, `obsidian-${asar}.asar`);
		if (existsSync(a)) cpSync(a, join(profile, `obsidian-${asar}.asar`));
	}
	const id = Buffer.from(name).toString("hex").padEnd(16, "0").slice(0, 16);
	writeFileSync(join(profile, "obsidian.json"), JSON.stringify({ vaults: { [id]: { path: vault, ts: Date.now(), open: true } } }));
	const child = spawn(OB_APP, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { detached: true, stdio: "ignore" });
	child.unref();
	writeFileSync(devFile(name), JSON.stringify({ name, port, profile, vault, pid: child.pid, build: build ?? null, asar }, null, 1));
	await waitPage(port);
	process.env.OBSIDIAN_CDP_PORT = String(port);
	const c = await connect({ port });
	// First open of a vault that has plugins: Obsidian asks whether to trust its author.
	for (let i = 0; i < 50; i++) {
		const state = await c.evaluate(`(() => {
			const b = [...document.querySelectorAll(".modal button")].find(b => b.innerText.includes("Trust author and enable plugins"));
			if (b) { const r = b.getBoundingClientRect(); return { trust: { x: r.left + r.width / 2, y: r.top + r.height / 2 } }; }
			return { ready: !!window.app?.workspace?.layoutReady, version: window.require?.("electron")?.ipcRenderer?.sendSync?.("version") };
		})()`).catch(() => ({}));
		if (state.trust) {
			for (const type of ["mousePressed", "mouseReleased"]) await c.send("Input.dispatchMouseEvent", { type, x: state.trust.x, y: state.trust.y, button: "left", clickCount: 1 });
			await sleep(1000);
			continue;
		}
		if (state.ready) break;
		await sleep(300);
	}
	const info = await c.evaluate(`(async () => { await new Promise(r => setTimeout(r, 1500)); return { version: window.require("electron").ipcRenderer.sendSync("version"), plugins: Object.keys(app.plugins.plugins), status: document.querySelector(".status-bar")?.innerText ?? "" }; })()`);
	c.close();
	console.log(JSON.stringify({ name, port, vault, ...info }));
	return info;
}

export async function down(name) {
	if (!existsSync(devFile(name))) return;
	const d = device(name);
	// The main process is the one launched with this profile and no --type=.
	let pids = [];
	try {
		pids = execFileSync("pgrep", ["-f", `--user-data-dir=${d.profile}`], { encoding: "utf8" }).trim().split("\n").filter(Boolean).map(Number);
	} catch { /* none */ }
	for (const p of pids) { try { process.kill(p, "SIGTERM"); } catch { /* gone */ } }
	for (let i = 0; i < 50; i++) {
		try { execFileSync("pgrep", ["-f", `--user-data-dir=${d.profile}`]); } catch { return; }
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
		const m = await waitModalText(o, ["is not set up yet", "is set up. Enter its operator key"]);
		const keyFile = `operator-${hostKey(relay)}`;
		if (m.includes("is not set up yet")) {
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
		link = await a.ev(`(async () => {
			const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
			let got = null; navigator.clipboard.writeText = async (t) => { got = t; return orig(t); };
			const b = [...document.querySelectorAll(".modal button")].find(b => b.innerText.includes("Copy setup link"));
			b.click(); await new Promise(r => setTimeout(r, 300)); navigator.clipboard.writeText = orig; return got;
		})()`);
		await a.press("Escape");
	} finally { a.close(); }
	if (!link) throw new Error("no setup link");
	const b = await drive(to);
	try {
		// What the OS does with an obsidian:// link: Obsidian receives it as a protocol URL.
		const u = new URL(link);
		const params = Object.fromEntries(u.searchParams);
		await b.ev(`app.workspace.trigger?.("yaos-noop"), (window.__yaosLink = ${JSON.stringify(link)})`);
		await b.ev(`(() => { const h = app.workspace.protocolHandlers?.get?.(${JSON.stringify(u.pathname.replace(/^\/+/, "") || u.host)}); if (!h) throw new Error("no protocol handler for " + ${JSON.stringify(u.host)}); h({ action: ${JSON.stringify(u.host)}, ...${JSON.stringify(params)} }); })()`);
		await b.find(".modal", "Device name", { timeoutMs: 15_000 });
		await setInputByName(b, "Device name", to);
		await b.click(".modal button.mod-cta");
		await waitStatus(b, (s) => /YAOS: (synced|syncing)/.test(s), 180_000);
	} finally { b.close(); }
	return { link: link.replace(/([?&](code|key|secret)=)[^&]+/g, "$1<redacted>") };
}

async function setInputByName(o, settingName, value) {
	const sel = await o.ev(`(() => {
		const it = [...document.querySelectorAll(".modal .setting-item")].find(s => s.querySelector(".setting-item-name")?.innerText.trim() === ${JSON.stringify(settingName)});
		const inp = it?.querySelector("input");
		if (!inp) return null;
		const r = inp.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
	})()`);
	if (!sel) throw new Error(`no input "${settingName}"`);
	await o.clickAt(sel.x, sel.y, { clickCount: 3 });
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
	if (cmd === "up") await up(name, { port: Number(arg("--port")), from: arg("--from"), empty: process.argv.includes("--empty"), build: arg("--build"), asar: arg("--asar", "1.14.5") });
	else if (cmd === "down") await down(name);
	else if (cmd === "create-vault") console.log(JSON.stringify(await createVault(name, { relay: arg("--relay"), vaultName: arg("--vault-name", name) })));
	else if (cmd === "pair") console.log(JSON.stringify(await pair(name, name2)));
	else { console.error("usage: see header"); process.exit(2); }
	process.exit(0);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
