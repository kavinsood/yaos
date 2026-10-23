// node e2e/obsidian/tracer.mjs install|dump [--title t] [--since ms]: installs tracer.js in the page, or prints its events.
import { readFileSync } from "node:fs";
import { connect } from "./cdp.mjs";
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const c = await connect({ title: arg("--title", "") });
try {
	if (process.argv[2] === "install") console.log(await c.evaluate(readFileSync(new URL("./tracer.js", import.meta.url), "utf8")));
	else {
		const since = Number(arg("--since", 0));
		const ev = await c.evaluate(`JSON.stringify((window.__yt?.events ?? []).filter(e => e.t >= ${since}))`);
		for (const e of JSON.parse(ev)) { const { t, kind, ...rest } = e; console.log(String(t).padStart(8), kind.padEnd(20), JSON.stringify(rest)); }
	}
} finally { c.close(); }
