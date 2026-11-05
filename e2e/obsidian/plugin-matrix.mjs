// Pinned extra plugins for real-app matrix vaults. Does not change the owner's pinned plugin set.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
export const EXTRA_PLUGINS = JSON.parse(readFileSync(new URL("./plugin-matrix.lock.json", import.meta.url), "utf8"));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function installExtraPlugins(vault, ids) {
 const config = join(vault, ".obsidian"), enabledFile = join(config, "community-plugins.json");
 const enabled = existsSync(enabledFile) ? JSON.parse(readFileSync(enabledFile, "utf8")) : [];
 for (const id of ids) {
  const plugin = EXTRA_PLUGINS.find((p) => p.id === id);
  if (!plugin) throw new Error(`Unpinned plugin ${id}`);
  const cached = join(homedir(), "yaos-bench/cache/extra-plugins", id, plugin.tag);
  const dest = join(config, "plugins", id);
  mkdirSync(cached, { recursive: true }); mkdirSync(dest, { recursive: true });
  for (const [file, want] of Object.entries(plugin.sha256)) {
   const from = join(cached, file);
   if (!existsSync(from) || hash(readFileSync(from)) !== want) {
    const url = `https://github.com/${plugin.repo}/releases/download/${plugin.tag}/${file}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok) throw new Error(`${id}/${file}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (hash(bytes) !== want) throw new Error(`${id}/${file}: SHA256 mismatch`);
    writeFileSync(from, bytes);
   }
   cpSync(from, join(dest, file));
  }
  const manifest = JSON.parse(readFileSync(join(dest, "manifest.json"), "utf8"));
  if (manifest.id !== id || manifest.version !== plugin.version) throw new Error(`${id}: manifest differs from pinned release`);
  if (!enabled.includes(id)) enabled.push(id);
 }
 writeFileSync(enabledFile, JSON.stringify(enabled, null, 2));
 return ids.map((id) => { const p = EXTRA_PLUGINS.find((p) => p.id === id); return `${id}@${p.version} (release ${p.tag})`; });
}
