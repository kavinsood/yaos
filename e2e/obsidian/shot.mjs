// node e2e/obsidian/shot.mjs <out.png> [--title t]: a screenshot of the Obsidian window.
import { writeFileSync } from "node:fs";
import { connect } from "./cdp.mjs";
const i = process.argv.indexOf("--title");
const c = await connect({ title: i >= 0 ? process.argv[i + 1] : "" });
const r = await c.send("Page.captureScreenshot", { format: "png" });
writeFileSync(process.argv[2], Buffer.from(r.data, "base64"));
c.close();
