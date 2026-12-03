import {freezeDevices} from "./freeze.mjs";
import {snapshotHarness} from "./source-snapshot.mjs";
// Sequential confirmation of the editing scenarios on fresh, paired, real Obsidian devices.
// node e2e/obsidian/edit-matrix.mjs --label edit --build DIR --relay URL --out DIR [--asar 1.14.5] [--secs 60] [--scenarios concurrent,first-save] [--seeds N] [--stress 0|1|2]
// A has the owner's plugin set; B has core plugins only. Stop before any restore after a failing run.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, loadavg } from "node:os";
import { join } from "node:path";
import { createVault, down, pair, up } from "./bench.mjs";
import { writeVault } from "./gen-vault.mjs";
import { sleep } from "./ui.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const label = arg("--label", "combined-edit");
const build = arg("--build");
const relay = arg("--relay");
const out = arg("--out");
const asar = arg("--asar", "1.14.5");
const secs = arg("--secs", "60");
const port = Number(arg("--port", "9421"));
const stress = Number(arg("--stress", "0"));
if (!Number.isSafeInteger(stress) || stress < 0 || stress > 2) throw new Error("editing stress must be 0, 1 or 2 CPU workers");
if (!build || !relay || !out) throw new Error("--build, --relay and --out required");
const a = `${label}-a`, b = `${label}-b`;
const root = join(homedir(), "yaos-bench");
const orig = join(root, "originals", `${label}-owner`);
const plain = join(root, "originals", `${label}-plain`);
const empty = join(root, "originals", `${label}-empty`);
const fullScenarios = ["concurrent", "solo-other", "solo-idle", "solo-open", "pauses", "switchback", "postsync", "folder", "big", "concurrent-ext", "offline", "offline-closed", "views"];
const scenarios = arg("--scenarios", fullScenarios.join(",")).split(",");
if (new Set(scenarios).size !== scenarios.length || scenarios.some(s => ![...fullScenarios, "first-save"].includes(s))) throw new Error("invalid or duplicate editing scenarios");
const nativeFirstSaveBurst = process.argv.includes("--native-first-save-burst");
if (nativeFirstSaveBurst && (asar !== "1.15.0" || scenarios.length !== 1 || scenarios[0] !== "first-save")) throw new Error("--native-first-save-burst requires only first-save on Obsidian 1.15.0");
if (process.argv.includes("--native-save-read") && (asar !== "1.15.0" || scenarios.length !== 1 || scenarios[0] !== "concurrent")) throw new Error("native save-read requires only concurrent on Obsidian1.15.0");
const seedOverride = arg("--seeds", null);
const firstSeed = Number(arg('--seed-start', '1'));
if (!Number.isSafeInteger(firstSeed) || firstSeed < 1) throw new Error('editing first seed must be a positive integer');
if (seedOverride !== null && (!Number.isSafeInteger(Number(seedOverride)) || Number(seedOverride) < 1 || Number(seedOverride) > 100)) throw new Error("editing seed count must be an integer from 1 to 100");
const rows = [];
mkdirSync(out, { recursive: true });
snapshotHarness(out);
let completed = false;
try {
	await writeVault(orig, 1, { extraPlugins: arg("--extra-plugins", "").split(",").filter(Boolean) });
	await writeVault(plain, 1, { plugins: false });
	mkdirSync(empty, { recursive: true });
	cpSync(join(plain, ".obsidian"), join(empty, ".obsidian"), { recursive: true });
	await up(a, { port, from: orig, build, asar });
	await createVault(a, { relay, vaultName: `${label}-${Date.now().toString(36)}` });
	await up(b, { port: port + 1, from: empty, build, asar });
	await pair(a, b);
	matrix: for (const scenario of scenarios) {
		const seeds = seedOverride === null ? (scenario === "big" ? 16 : ["folder", "pauses"].includes(scenario) ? 6 : 2) : Number(seedOverride);
		for (let seed = firstSeed; seed < firstSeed + seeds; seed++) {
			while (loadavg()[0] >= 7.5 - stress) { console.log(`waiting for machine load <${7.5 - stress}`); await sleep(30_000); }
			const dir = join(out, `${scenario}-s${seed}`);
			mkdirSync(dir, { recursive: true });
			const hogs = Array.from({ length: stress }, () => spawn(process.execPath, ["-e", "for (;;) {}"], { stdio: "ignore" }));
			let child;
			try { child = spawnSync(process.execPath, [new URL("./exp-edit.mjs", import.meta.url).pathname,
				"--scenario", scenario, "--seed", String(seed), "--secs", secs, "--orig", orig,
				"--a", a, "--b", b, "--out", dir,
                ...(process.argv.includes("--native-save-read") ? ["--native-save-read"] : []),
				...(nativeFirstSaveBurst ? ["--native-first-save-burst"] : []),
			], { encoding: "utf8", timeout: 30 * 60_000, maxBuffer: 64 << 20 });
			} finally { for (const hog of hogs) hog.kill("SIGKILL"); }
			writeFileSync(join(dir, "log.txt"), `${child.stdout ?? ""}\n${child.stderr ?? ""}`);
			const result = existsSync(join(dir, "result.json")) ? JSON.parse(readFileSync(join(dir, "result.json"), "utf8")) : null;
			const problems = [...(result?.problems ?? [{ kind: "no-result" }])];
			if (child.status !== 0 && !problems.length) problems.push({ kind: "child-exit", status: child.status, signal: child.signal });
			if (["concurrent", "solo-other"].includes(scenario) && (result?.notes.nativeFocusSwitches ?? 0) < 20) problems.push({ kind: "insufficient-native-focus-switches" });
			const row = { scenario, seed, stress, obsidianVersion: asar, problems, notes: result?.notes ?? null, dir };
			rows.push(row);
			writeFileSync(join(out, "summary.json"), JSON.stringify(rows, null, 2));
			console.log(`${scenario} seed ${seed}: ${problems.length} problems; ${result?.notes.typedChars ?? 0} characters; ${result?.notes.nativeFocusSwitches ?? 0} native focus switches`);
			if (problems.length) { process.exitCode = 1; break matrix; }
		}
	}
	completed = rows.every((r) => r.problems.length === 0);
} finally {
	if (!completed) freezeDevices([a, b], join(out, "frozen-processes.json"));
	else { await down(a); await down(b); }
}
