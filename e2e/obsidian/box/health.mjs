// :8080 health for the Worker and its keepalive cron: load, memory, uptime, and the Obsidian processes running.
import { createServer } from "node:http";
import { loadavg, totalmem, freemem, uptime, cpus } from "node:os";
import { execFileSync } from "node:child_process";
createServer((req, res) => {
	let obsidian = 0;
	try { obsidian = execFileSync("pgrep", ["-c", "-f", "/opt/obsidian/obsidian --"], { encoding: "utf8" }).trim() | 0; } catch { /* none */ }
	res.setHeader("content-type", "application/json");
	res.end(JSON.stringify({ ok: true, box: process.env.BOX_NAME ?? null, load: loadavg(), cpus: cpus().length, memFreeMiB: Math.round(freemem() / 2 ** 20), memTotalMiB: Math.round(totalmem() / 2 ** 20), uptimeS: Math.round(uptime()), obsidian }));
}).listen(8080);
