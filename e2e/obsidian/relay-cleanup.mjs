// Delete a synthetic run's relay vault after preserving its evidence. Dry-run unless --apply.
// node e2e/obsidian/relay-cleanup.mjs --label LABEL [--apply]
// Both bench devices must be stopped, use the same relay/vault, and the registry name must match LABEL exactly.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ROOT, device } from "./bench.mjs";
const arg = (key) => { const i = process.argv.indexOf(key); return i < 0 ? null : process.argv[i + 1]; };
const labels = (arg("--labels") ?? arg("--label") ?? "").split(",");
const count = Number(arg("--devices") ?? 2);
assert.ok([2, 3].includes(count), "--devices must be 2 or 3");
const selected = labels.map((label) => {
assert.ok(label && /^[a-z0-9][a-z0-9-]+$/.test(label), "--label/--labels must name synthetic runs");
const identities = [];
for (const suffix of ["a", "b", "c"].slice(0, count)) {
 const name = `${label}-${suffix}`, d = device(name);
 assert.equal(resolve(d.vault), join(ROOT, "vaults", name), "device must be the isolated bench vault");
 assert.equal(resolve(d.profile), join(ROOT, "profiles", name), "device must be the isolated bench profile");
 let running = false;
 try { running = !!execFileSync("pgrep", ["-f", "--", `--user-data-dir=${d.profile}( |$)`], { encoding: "utf8" }).trim(); }
 catch (e) { if (e.status !== 1) throw e; }
 assert.equal(running, false, `${name} must be stopped before relay deletion`);
 identities.push(JSON.parse(readFileSync(join(d.vault, ".obsidian/plugins/yaos/data.json"), "utf8")).identity);
}
const [identity] = identities;
for (const peer of identities.slice(1)) { assert.equal(identity.vaultId, peer.vaultId); assert.equal(identity.host, peer.host); }
assert.equal(new URL(identity.host).origin, "https://yaos-relay2-obsidian-bench.kavinsood.workers.dev", "cleanup is restricted to the dedicated bench relay");
return { label, identity };
});
const base = "https://yaos-relay2-obsidian-bench.kavinsood.workers.dev";
const operator = readFileSync(join(ROOT, "keys", `operator-${new URL(base).host}`), "utf8").trim();
let cookie = "";
async function api(method, path, body) {
 const response = await fetch(base + path, { method, signal: AbortSignal.timeout(60_000), headers: {
  Origin: base, "Content-Type": "application/json", "User-Agent": "YAOS-bench-maintenance", ...(cookie ? { Cookie: cookie } : {}),
 }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
 if (path === "/operator/login") cookie = response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
 const value = await response.json();
 assert.equal(response.status, 200, `${method} ${path}: HTTP ${response.status} (${value.error ?? "unexpected response"})`);
 return value;
}
try {
 await api("POST", "/operator/login", { operatorRecoveryKey: operator });
 for (const {label, identity} of selected) {
 const state = await api("GET", "/operator/state");
 const vault = state.vaults.find((v) => v.vaultId === identity.vaultId);
 if (!vault) console.log(JSON.stringify({ label, status: "already-absent" }));
 else {
  assert.ok(vault.name.startsWith(`${label}-`), "registered vault name must match this synthetic run");
  const suffix = vault.name.slice(label.length + 1);
  assert.ok(/^[a-z0-9]+$/.test(suffix), "registered name must have only the harness timestamp suffix");
  if (process.argv.includes("--apply")) {
   await api("DELETE", `/operator/vaults/${vault.vaultId}`, { confirmVaultId: vault.vaultId });
   const after = await api("GET", "/operator/state");
   assert.ok(!after.vaults.some((v) => v.vaultId === vault.vaultId), "deleted vault must disappear from registry");
  }
  console.log(JSON.stringify({ label, vaultId: vault.vaultId, name: vault.name, status: process.argv.includes("--apply") ? "deleted" : "dry-run" }));
 }
 }
} finally { if (cookie) await api("POST", "/operator/logout", {}).catch(() => {}); }
