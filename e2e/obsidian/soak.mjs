// Detached real-app mixed-session runner. Fresh synthetic pairs/triples; stop on the first failure, preserve it.
// --build DIR --relay URL --out DIR --preflight JSON [--hours 24] [--steps 200] [--seed 1]
// --validation bypasses release preflight and NEVER qualifies as the 24-hour gate.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import { ROOT, device, down } from "./bench.mjs";
import { EXTRA_PLUGINS } from "./plugin-matrix.mjs";
import { sleep } from "./ui.mjs";
const arg = (key, fallback) => { const i = process.argv.indexOf(key); return i < 0 ? fallback : process.argv[i + 1]; };
const build = resolve(arg("--build", "")), relay = arg("--relay"), out = resolve(arg("--out", ""));
const validation = process.argv.includes("--validation"), hours = Number(arg("--hours", "24"));
const steps = Number(arg("--steps", "200")), firstSeed = Number(arg("--seed", "1"));
const label = arg("--label", `soak-${Date.now().toString(36)}`);
const caseLimit = Number(arg("--case-limit", validation ? "1" : "Infinity"));
assert.ok(build.startsWith(`${ROOT}/builds/`) && out.startsWith(`${ROOT}/results/`) && relay, "build/results must be isolated bench paths; --relay required");
assert.equal(new URL(relay).origin, "https://yaos-relay2-obsidian-bench.kavinsood.workers.dev");
assert.ok(/^[a-z0-9-]+$/.test(label));
assert.ok(hours > 0 && steps > 0 && Number.isInteger(steps) && firstSeed >= 1 && Number.isInteger(firstSeed));
assert.ok(validation ? Number.isInteger(caseLimit) && caseLimit > 0 : caseLimit === Infinity, "case limits are only for validation runs");
assert.ok(!existsSync(join(out, "summary.json")), "use a fresh result directory; failed clocks cannot resume");
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const buildHash = sha(join(build, "main.js"));
const preflightFile = arg("--preflight");
const preflight = preflightFile ? JSON.parse(readFileSync(preflightFile, "utf8")) : null;
if (!validation) {
 assert.ok(hours >= 24, "release gate requires at least 24 actual random-session hours");
 assert.ok(preflight?.realSuiteGreen === true && preflight.buildSha256 === buildHash && preflight.proofs?.length > 0,
  "a passing real-suite preflight for this exact build is required");
}
execFileSync("git", ["diff", "--exit-code", "--", "src", "e2e/obsidian", "scripts", "package.json"]);
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const harnessTree = execFileSync("git", ["rev-parse", "HEAD:e2e/obsidian"], { encoding: "utf8" }).trim();
const upstream = execFileSync("git", ["rev-parse", "--abbrev-ref", "@{upstream}"], { encoding: "utf8" }).trim();
execFileSync("git", ["merge-base", "--is-ancestor", source, upstream]);
const configs = [{ name: "owner", ids: [] }, ...EXTRA_PLUGINS.map((p) => ({ name: p.id, ids: [p.id] })),
 { name: "all", ids: EXTRA_PLUGINS.map((p) => p.id) }].flatMap((p) => ["1.14.5", "1.15.0"].map((version) => ({ ...p, version }))).flatMap((p) => [2, 3].map((devices) => ({ ...p, devices })));
const required = ["open", "type", "rename", "move", "create", "delete", "newtab", "closetab", "nexttab", "split", "back", "forward",
 "togglemode", "undo", "paste", "replace", "reload", "restart", "plugin", "net", "external", "workerCrash", "engineRestart"];
const state = { label, source, harnessTree, buildSha256: buildHash, validation, hours, steps, firstSeed,
 startedAt: new Date().toISOString(), actualRandomMs: 0, status: "preparing", qualifies24h: false, coverage: {}, risky: {}, cases: [] };
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "preflight.json"), JSON.stringify(preflight ?? { validation: true }, null, 2));
const save = () => writeFileSync(join(out, "summary.json"), JSON.stringify(state, null, 2));
const release = arg("--backup-release", "linux-bench-progress-2026-11-05");
function backup(name, dir, bootstrap = false) {
 const archive = join(ROOT, "archives", `${label}-${name}.tar`);
 const args = ["-cf", archive, "-C", dir, "."];
 if (bootstrap) args.push("-C", build, "main.js", "manifest.json");
 execFileSync("tar", args);
 assert.ok(statSync(archive).size < 1_900_000_000, "artifact exceeds single release asset limit; preserved locally");
 writeFileSync(`${archive}.sha256`, `${sha(archive)}  ${archive}\n`);
 execFileSync("gh", ["release", "upload", release, archive, `${archive}.sha256`, "--repo", "kavinsood/yaos-real-app"], { stdio: "inherit" });
}
function child(file, args, env, log, timeout = 45 * 60_000) {
 const r = spawnSync(process.execPath, [new URL(file, import.meta.url).pathname, ...args], { env, encoding: "utf8", timeout, maxBuffer: 64 << 20 });
 writeFileSync(log, `${r.stdout ?? ""}\n${r.stderr ?? ""}`);
 assert.equal(r.status, 0, `${file} failed (${r.signal ?? r.status}); inspect ${log}`);
}
function requireIdleBench() {
 const p = spawnSync("pgrep", ["-f", "--", `--user-data-dir=${ROOT}/profiles/`], { encoding: "utf8" });
 assert.equal(p.status, 1, `another bench app is still running (${p.stdout?.trim() ?? "pgrep failed"}); preserve/stop it before starting another experiment`);
}
try {
 requireIdleBench();
 save(); backup("bootstrap", out, true);
 for (let i = 0; ; i++) {
  const counts = new Set(state.cases.map((c) => `${c.version}/${c.plugins}/${c.devices}`));
  if (validation && i >= caseLimit) break;
  if (!validation && state.actualRandomMs >= hours * 3_600_000 && counts.size === configs.length &&
   required.every((k) => (state.coverage[k] ?? 0) > 0) && (state.risky["workerCrash.detected"] ?? 0) >= 24 &&
   (state.risky["workerCrash.savedAndEditorStraddleReplica"] ?? 0) >= 24 &&
   (state.risky["external.overlap-window"] ?? 0) >= 16 && (state.risky["external.expected-copy"] ?? 0) >= 16) break;
  const config = configs[i % configs.length], seed = firstSeed + i;
  const name = `${label}-${config.version.replaceAll(".", "")}-${config.name}-d${config.devices}-s${seed}`;
  const dir = join(out, `s${seed}-${config.version}-${config.name}-d${config.devices}`);
  const deviceKeys = ["a", "b", "c"].slice(0, config.devices);
  while (loadavg()[0] >= 7.5) { state.status = "waiting for load <7.5"; save(); await sleep(30_000); }
  assert.equal(sha(join(build, "main.js")), buildHash, "tested build changed mid-clock");
  assert.equal(execFileSync("git", ["rev-parse", "HEAD:e2e/obsidian"], { encoding: "utf8" }).trim(), harnessTree, "harness changed mid-clock");
  execFileSync("git", ["diff", "--exit-code", "--", "e2e/obsidian"]);
  mkdirSync(dir, { recursive: true }); state.status = `running ${name}`; save();
  requireIdleBench();
  const env = { ...process.env, OBSIDIAN_APP: join(ROOT, "apps", config.version, "obsidian"), YAOS_TEST_JOBS: "1", YAOS_SIM_JOBS: "1" };
  const args = ["--label", name, "--build", build, "--relay", relay, "--profile", "soak", "--seed", String(seed),
   "--devices", String(config.devices), "--vault-seed", String(1 + i % 3), "--steps", String(steps), "--asar", config.version, "--port", "9461", "--out", dir];
  if (config.ids.length) args.push("--extra-plugins", config.ids.join(","));
  child("exp-fileops.mjs", args, env, join(dir, "runner.log"));
  const result = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
  assert.equal(result.devices, config.devices);
  assert.deepEqual(Object.keys(result.trace).sort(), deviceKeys);
  assert.equal(result.harnessError, null); assert.equal(result.violations.length, 0); assert.equal(result.steps, steps);
	for (const trace of Object.values(result.trace)) assert.equal(trace.openDocInGap, 0, "document opened during the native load gap");
  const durationMs = result.groups.reduce((sum, g) => sum + g.ms, 0);
  assert.ok(durationMs > 0 && Object.values(result.nativeFocus).reduce((n, d) => n + d.checks, 0) > 0);
  const actions = JSON.parse(readFileSync(join(dir, "actions.json"), "utf8"));
  for (const key of deviceKeys) {
   assert.ok(result.nativeFocus[key].checks > 0 && actions.some((a) => a.dev === key && ["type", "paste", "replace"].includes(a.op)), `${key} must actually receive editing input`);
  }
  for (const action of actions) state.coverage[action.op] = (state.coverage[action.op] ?? 0) + 1;
  for (const [key, count] of Object.entries(result.coverage)) if (!key.includes("@")) state.risky[key] = (state.risky[key] ?? 0) + count;
  state.actualRandomMs += durationMs;
  state.cases.push({ seed, version: config.version, plugins: config.name, devices: config.devices, durationMs, nativeFocus: result.nativeFocus, dir });
  state.status = `backing up ${name}`; save();
  for (const key of deviceKeys) await down(`${name}-${key}`);
  backup(`s${seed}`, dir);
  child("relay-cleanup.mjs", ["--label", name, "--devices", String(config.devices), "--apply"], env, join(dir, "relay-cleanup.log"), 120_000);
  // The exact full capture is off-machine before any passing artifact/profile is pruned.
  for (const suffix of deviceKeys) {
   const d = device(`${name}-${suffix}`);
   assert.equal(resolve(d.vault), join(ROOT, "vaults", `${name}-${suffix}`));
   assert.equal(resolve(d.profile), join(ROOT, "profiles", `${name}-${suffix}`));
   rmSync(d.vault, { recursive: true, force: true }); rmSync(d.profile, { recursive: true, force: true });
  }
  const keep = new Set(["result.json", "replay.json", "actions.json", "groups.json", "model.json", "log.txt", "runner.log", "relay-cleanup.log"]);
  for (const file of readdirSync(dir)) if (!keep.has(file)) rmSync(join(dir, file), { recursive: true, force: true });
  console.log(`${name}: passed; ${(state.actualRandomMs / 3_600_000).toFixed(3)} actual random hours`); save();
 }
 state.status = "passed"; state.qualifies24h = !validation && state.actualRandomMs >= 24 * 3_600_000;
 state.finishedAt = new Date().toISOString(); save(); backup("completed", out);
} catch (e) {
 state.status = "failed"; state.qualifies24h = false; state.clockResetRequired = true;
 state.error = String(e?.stack ?? e); save(); console.error(state.error); process.exitCode = 1;
 // Failed devices and raw captures remain intact. Stop them explicitly before stopping the systemd service.
 if (process.env.INVOCATION_ID) for (;;) await sleep(60_000);
}
