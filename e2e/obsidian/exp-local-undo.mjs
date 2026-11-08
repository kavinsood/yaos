// Real desktop pre-overwrite proof: real input + deployed relay; journal oracle reads only Node fs.
// --label NAME --build DIR --relay URL --out DIR [--asar VERSION] [--port 9441]
// Failure preserves both devices. Run bench down before stopping its supervising service.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { Dev, World, waitFor } from "./fileops.mjs";
import { OPS } from "./fileops-actions.mjs";
import { kill9, relaunch } from "./bench.mjs";
import { readNotes } from "./restore.mjs";
import { saveIndexedDB } from "./indexeddb.mjs";
const arg = (key, fallback) => { const i = process.argv.indexOf(key); return i < 0 ? fallback : process.argv[i + 1]; };
const label = arg("--label", "local-undo"), build = arg("--build"), relay = arg("--relay"), out = arg("--out");
const asar = arg("--asar", "1.14.5"), port = arg("--port", "9441");
assert.ok(build && relay && out, "--build, --relay, --out are required");
mkdirSync(out, { recursive: true });
const path = "buffer/relay/training version.md", other = "replica (skill)/reward prompt design.md";
const tokens = [" zq-undo-first", " zq-undo-second"], blockedToken = " zq-undo-blocked";
const replay = [
 { op: "closed-peer-native-write", steps: [[{ dev: "b", op: "open", path: other, via: "explorer" }], [{ dev: "a", op: "open", path, via: "explorer" }], [{ dev: "a", op: "type", path, text: tokens[0] }]] },
 { op: "open-peer-native-save", steps: [[{ dev: "b", op: "open", path, via: "explorer" }], [{ dev: "b", op: "type", path, text: tokens[1] }]] },
];
writeFileSync(join(out, "input.json"), JSON.stringify(replay, null, 2));
const child = spawnSync(process.execPath, [new URL("./exp-fileops.mjs", import.meta.url).pathname,
 "--label", label, "--build", build, "--relay", relay, "--out", join(out, "writes"),
 "--asar", asar, "--port", port, "--profile", "edit", "--vault-seed", "1", "--replay", join(out, "input.json")],
 { encoding: "utf8", timeout: 20 * 60_000, maxBuffer: 32 << 20 });
writeFileSync(join(out, "writes.log"), `${child.stdout ?? ""}\n${child.stderr ?? ""}`);
const result = { obsidianVersion: asar, status: "running", nativePreimages: 0, recoveredCopies: 0, killedProcesses: 0, blockedOverwrites: 0, violations: [] };
const devs = {};
const journal = (vault) => join(vault, ".obsidian/plugins/yaos/undo");
function entries(vault) {
 const dir = journal(vault);
 if (!existsSync(dir)) return [];
 return readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => {
  const row = JSON.parse(readFileSync(join(dir, n), "utf8"));
  return { ...row, bytes: readFileSync(join(dir, `${row.id}.bin`)) };
 });
}
try {
 assert.equal(child.status, 0, "real write scenario failed; inspect writes/result.json");
 for (const key of ["a", "b"]) {
  devs[key] = await new Dev(`${label}-${key}`).connect();
  await devs[key].ensureTracer(readFileSync(new URL("./tracer.js", import.meta.url), "utf8"));
 }
 const expected = readNotes(devs.a.vault), full = expected.get(path);
 assert.ok(full.endsWith(tokens.join("")));
 const original = full.slice(0, -tokens.join("").length);
 for (const d of Object.values(devs)) {
  const rows = entries(d.vault).filter((r) => r.path === path);
  for (const text of [original, original + tokens[0]]) {
   assert.ok(rows.some((r) => r.bytes.equals(Buffer.from(text))), `${d.name}: missing exact preimage`);
   result.nativePreimages++;
  }
 }
 // This is a process crash, not graceful quit: a committed local recovery must survive independently.
 devs.a.o.close();
 await kill9(`${label}-a`); result.killedProcesses++;
 await relaunch(`${label}-a`);
 await devs.a.connect();
 await devs.a.ensureTracer(readFileSync(new URL("./tracer.js", import.meta.url), "utf8"));
 await waitFor(() => devs.a.ev('!!app.plugins.plugins.yaos?.controller?.runtime?.engine?.isReady'), { timeoutMs: 60_000, what: "engine back after process crash" });
 const candidate = entries(devs.a.vault).filter((r) => r.path === path).sort((a, b) => b.time - a.time || b.id.localeCompare(a.id))[0];
 assert.ok(candidate);
 const before = new Set(readNotes(devs.a.vault).keys());
 await devs.a.front();
 await devs.a.o.palette("YAOS: Browse local recovery copies");
 const point = await waitFor(() => devs.a.ev(`(() => {
  for (const row of document.querySelectorAll(".modal .setting-item")) {
   if (row.querySelector(".setting-item-name")?.textContent !== ${JSON.stringify(path)}) continue;
   const button = row.querySelector("button");
   button.scrollIntoView({block:"center"}); const r = button.getBoundingClientRect();
   return {x:r.left+r.width/2,y:r.top+r.height/2};
  } return null;
 })()`), { what: "recovery entry and its real button" });
 await devs.a.o.clickAt(point.x, point.y);
 const recovered = await waitFor(() => [...readNotes(devs.a.vault).keys()].find((p) => !before.has(p)), { timeoutMs: 20_000, what: "recovered sibling on disk" });
 assert.deepEqual(readFileSync(join(devs.a.vault, recovered)), candidate.bytes);
 assert.equal(readFileSync(join(devs.a.vault, path), "utf8"), full);
 expected.set(recovered, candidate.bytes.toString("utf8"));
 result.recoveredCopies++;
 await devs.a.o.press("Escape");
 // Deny backup writes from outside the app. The next actual editor save must fail before overwriting its file.
 const inputWorld = new World({ devs, orig: expected, rng: () => 0, out, label });
 chmodSync(journal(devs.a.vault), 0o500);
 try {
  await OPS.type(inputWorld, devs.a, { path, text: blockedToken, delay: 0 });
  assert.ok(inputWorld.cov["editor.nativeFocus"] >= 1, "real input focused the intended editor");
  assert.equal(inputWorld.model.get(path).text, full + blockedToken);
  writeFileSync(join(out, "input-coverage.json"), JSON.stringify(inputWorld.cov, null, 2));
  await devs.a.o.press("s", devs.a.o.MOD);
  await waitFor(() => devs.a.ev('document.body.innerText.includes("YAOS blocked a save because its recovery copy failed")'), { timeoutMs: 15_000, what: "real backup failure notice" });
  assert.equal(readFileSync(join(devs.a.vault, path), "utf8"), full);
  assert.equal((await devs.a.recent()).text, full + blockedToken);
  result.blockedOverwrites++;
  await waitFor(() => devs.a.ev('app.plugins.plugins.yaos.controller.runState().phase === "stopped"'), { what: "sync stopped after backup failure" });
 } finally { chmodSync(journal(devs.a.vault), 0o700); }
 await devs.a.o.press("s", devs.a.o.MOD);
 await devs.a.o.palette("YAOS: Restart sync engine");
 expected.set(path, full + blockedToken);
 await waitFor(async () => {
  for (const d of Object.values(devs)) {
   const actual = readNotes(d.vault);
   if (actual.size !== expected.size || [...expected].some(([p, text]) => actual.get(p) !== text)) return false;
   for (const leaf of await d.leaves()) if (leaf.type === "markdown" && leaf.path && expected.has(leaf.path) && leaf.text !== expected.get(leaf.path)) return false;
  }
  return true;
 }, { timeoutMs: 120_000, what: "all files and open editors converge after recovery and blocked save" });
 result.status = "passed";
} catch (e) {
 result.status = "failed";
 result.violations.push({ kind: "local-recovery", message: String(e?.message ?? e), stack: e?.stack });
 process.exitCode = 1;
} finally {
 for (const [key, d] of Object.entries(devs)) {
  writeFileSync(join(out, `journal-${key}.json`), JSON.stringify(entries(d.vault).map(({ bytes, ...r }) => ({ ...r, base64: bytes.toString("base64") })), null, 2));
  await d.shot(join(out, `screenshot-${key}.png`)).catch(() => {});
  writeFileSync(join(out, `trace-${key}.json`), JSON.stringify(await d.traceEvents(), null, 1));
  if (result.status === "failed") await saveIndexedDB(d.o.c, join(out, `indexeddb-${key}.json`)).catch(() => {});
  d.o.close();
 }
 writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 2));
 console.log(JSON.stringify(result));
}
