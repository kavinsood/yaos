// A seeded synthetic vault in the shape of the owner's vault (the one YAOS corrupted on first use), for the bench. The
// shape is from read-only statistics of that vault on 2026-10-23 (no note content was copied): 50 notes in 10 folders
// up to two deep, three depth-1 folders with a folder note (folder-notes plugin, note named like its folder, hidden in
// the explorer), the note size distribution below (one 475K-char note, two ~60K, the rest 0.2K-40K), names with
// spaces and punctuation, few links, headings and bullet lists in about half the notes, long unbroken paragraphs in
// some. Its .obsidian is the owner's setup: folder-notes, obsidian-hider and minimal-settings (their settings as the
// owner had them), the Minimal theme and the snippet that keeps the status bar visible. The plugins and the theme
// are fetched from their GitHub releases (the community plugin install URLs) and checked against pinned sha256s.
//
//   node e2e/obsidian/gen-vault.mjs --seed 1 --out <dir> [--hub-chars 474679] [--no-plugins]
//   --hub-chars: the big note's size (bigger: Obsidian's load of it takes longer, so the load gap is wider).
//   Writes <dir> (replaced) and <dir>.json: { seed, hub (the big note), big (notes > 50K chars), folderNotes, notes }.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { installExtraPlugins } from "./plugin-matrix.mjs";

// Note sizes in chars (UTF-16 units) of the owner's vault, rounded: the distribution every vault draws from.
const SIZES = [
	220, 350, 680, 870, 880, 900, 1000, 1100, 1400, 1400, 1500, 1800, 1800, 1900, 2600, 2700, 2900, 3600, 3900, 4500,
	4500, 5000, 5300, 5300, 5500, 5700, 5800, 5800, 5900, 6400, 6500, 8600, 9300, 9500, 9900, 12000, 12000, 13000,
	14000, 15000, 16000, 17000, 17000, 19000, 30000, 31000, 39000,
];
const BIG = 474_679; // the note the corruption hit (4374 lines, 204 headings, 447 list items)
const LARGE = [59_921, 61_291];
// Folders: [depth-1 parent index or -1, notes in it (folder note included), has a folder note].
const FOLDERS = [
	[-1, 3, false], [-1, 8, false], [-1, 6, true], [-1, 3, true], [-1, 6, true], // depth 1 (index 4 holds the big note)
	[1, 9, false], [1, 3, false], [1, 2, false], [4, 5, false], // depth 2
];
const ROOT_NOTES = 5;

const PLUGINS = [
	{ id: "obsidian-minimal-settings", repo: "kepano/obsidian-minimal-settings", version: "9.0.0", sha256: {
		"main.js": "f754e0ce6523e433bff8e7995a848f7d7fac205399f9ab3b1258430261fd90c4",
		"manifest.json": "2038f9c1f5ca026ebc1f3e156bad97c671d2c401a20718384508ef72071e8c5f",
		"styles.css": "50084760da927a5bf5ac1b9d3b960dc52e1d0a3bf690e54df8f4d76f8212628c" },
	data: { lightStyle: "minimal-light", darkStyle: "minimal-dark", lightScheme: "minimal-default-light", darkScheme: "minimal-default-dark", lineHeight: 1.5, lineWidth: 40, lineWidthWide: 50, maxWidth: 88, textSmall: 13, imgGrid: false, imgWidth: "img-default-width", tableWidth: "table-default-width", iframeWidth: "iframe-default-width", mapWidth: "map-default-width", chartWidth: "chart-default-width", colorfulHeadings: false, colorfulFrame: false, colorfulActiveStates: false, trimNames: true, labeledNav: true, fullWidthMedia: true, bordersToggle: false, minimalStatus: true, focusMode: true, underlineInternal: false, underlineExternal: false, folding: true, lineNumbers: false, readableLineLength: true } },
	{ id: "obsidian-hider", repo: "kepano/obsidian-hider", version: "1.7.1", sha256: {
		"main.js": "1aae6b0a59e5212af0547bce86c6df1d1bdf00af2ed5fe427c061246686352be",
		"manifest.json": "98af5d65438368adb86be18f8afea80f778acfef3a594b179bd1f5a7815ed359",
		"styles.css": "feea610c7da9b46c8cfbddd7d19f8985ee93454af2c4970d689c00e12e5770c5" },
	data: { hideStatus: false, hideTabs: false, hideScroll: true, hideSidebarButtons: true, hideTooltips: false, hideFileNavButtons: true, hideSearchSuggestions: false, hideSearchCounts: false, hideInstructions: false, hidePropertiesReading: false, hideVault: true } },
	{ id: "folder-notes", repo: "LostPaul/obsidian-folder-notes", version: "1.8.26", sha256: {
		"main.js": "83d7b91819abac39626349c1b20aef2503a7cb4339334d52115650aec011a216",
		"manifest.json": "d68704cb787fb687a3d6261a77e93d39c9409ef1dab4e37bfc67a6f96b493536",
		"styles.css": "c736732880c7737a30f713d5496f36612a4f64cce96bab0315397ce14b975f6b" },
	data: { syncFolderName: true, ctrlKey: true, altKey: false, hideFolderNote: true, templatePath: "", autoCreate: false, autoCreateFocusFiles: true, autoCreateForAttachmentFolder: false, autoCreateForFiles: false, enableCollapsing: false, excludeFolders: [], whitelistFolders: [], showDeleteConfirmation: false, underlineFolder: false, stopWhitespaceCollapsing: true, underlineFolderInPath: false, openFolderNoteOnClickInPath: true, openInNewTab: false, focusExistingTab: false, oldFolderNoteName: "{{folder_name}}", folderNoteName: "{{folder_name}}", folderNoteType: ".md", disableFolderHighlighting: false, newFolderNoteName: "{{folder_name}}", storageLocation: "insideFolder", syncDelete: false, showRenameConfirmation: true, useSubmenus: true, syncMove: true, frontMatterTitle: { enabled: false, explorer: true, path: true }, settingsTab: "file_explorer", supportedFileTypes: ["md", "canvas", "base"], boldName: false, boldNameInPath: false, cursiveName: false, cursiveNameInPath: false, disableOpenFolderNoteOnClick: false, openByClick: true, openWithCtrl: false, openWithAlt: false, hideCollapsingIcon: false, hideCollapsingIconForEmptyFolders: false, tabManagerEnabled: true, ignoreAttachmentFolder: true, deleteFilesAction: "trash", openSidebar: { mobile: false, desktop: true }, highlightFolder: true, persistentSettingsTab: { afterRestart: true, afterChangingTab: true }, firstTimeInsertOverview: true, fvGlobalSettings: { autoUpdateLinks: false }, hideFolderNoteNameInPath: false } },
];
const THEME = { name: "Minimal", repo: "kepano/obsidian-minimal", version: "9.1.4", sha256: {
	"theme.css": "b63ef8a162529a06a945b51a4dacf73333b1d273660be26c86def455584996a8",
	"manifest.json": "67a4ff8e848607644a3092bb5b016c934dba0672a3411143e314348ac6d4f7e7" } };
const CORE_PLUGINS = { "file-explorer": true, "global-search": true, switcher: true, graph: true, backlink: false, canvas: false, "outgoing-link": false, "tag-pane": false, footnotes: false, properties: false, "page-preview": true, "daily-notes": false, templates: false, "note-composer": false, "command-palette": true, "slash-command": true, "editor-status": false, bookmarks: true, "zk-prefixer": true, "random-note": false, outline: true, "word-count": true, slides: false, "audio-recorder": false, workspaces: true, "file-recovery": true, publish: false, sync: false, bases: true, webviewer: false };
const STATUS_SNIPPET = ".minimal-focus-mode:not(.minimal-status-off) .status-bar {\n    opacity: 1;\n    transition: opacity var(--focus-animation-duration) ease-in-out;\n}\n";

const WORDS = ("model training data agent tool memory context window loss gradient batch eval benchmark paper idea draft " +
	"system design sync engine relay vault note editor buffer replica merge conflict token stream queue worker state " +
	"plan review result failure retry budget latency throughput cache index search query embedding vector layer head " +
	"attention prompt sample policy reward value critic actor rollout episode environment task skill harness dataset " +
	"portfolio essay project week goal habit reading list summary question answer insight trade-off approach version " +
	"café naïve résumé façade über déjà-vu").split(" ");
const PUNCT = ["—", "“quoted”", "it’s", "→", "½", "✓", "🙂"];

function rng(seed) {
	let a = seed >>> 0;
	return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

export function generate(seed, { hubChars = BIG } = {}) {
	const r = rng(seed);
	const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
	const pick = (xs) => xs[Math.floor(r() * xs.length)];
	const words = (n) => Array.from({ length: n }, () => (r() < 0.03 ? pick(PUNCT) : pick(WORDS))).join(" ");
	const used = new Set();
	function name(lo = 6, hi = 33) {
		for (;;) {
			const ws = words(int(1, 5)).replace(/[“”🙂✓½→—]/g, "").split(/\s+/).filter(Boolean);
			while (ws.length > 1 && ws.join(" ").length > hi - 12) ws.pop();
			let n = ws.join(" ");
			const p = r();
			if (p < 0.12) n = n.replace(" ", " & ");
			else if (p < 0.2) n = `${n} (${pick(WORDS)})`;
			else if (p < 0.26) n = n.replace(" ", ", ");
			else if (p < 0.3) n = `${n}'s ${pick(WORDS)}`;
			if (n.length >= lo && n.length <= hi && !used.has(n.toLowerCase())) { used.add(n.toLowerCase()); return n; }
		}
	}
	// Folders and the paths of their notes.
	const folders = [];
	for (const [parent, count, folderNote] of FOLDERS) {
		const path = parent < 0 ? name(5, 18) : `${folders[parent].path}/${name(5, 18)}`;
		folders.push({ path, count, folderNote });
	}
	const notes = []; // { path, size, style }
	const add = (dir, base) => notes.push({ path: dir ? `${dir}/${base}.md` : `${base}.md` });
	for (let i = 0; i < ROOT_NOTES; i++) add("", name());
	for (const f of folders) {
		let n = f.count;
		if (f.folderNote) { add(f.path, f.path.split("/").pop()); n--; }
		for (let i = 0; i < n; i++) add(f.path, name());
	}
	// Sizes: the big note in the depth-1 folder with a folder note (index 4), one ~60K beside it and one at the root,
	// the rest a shuffle of the distribution.
	const bigFolder = folders[4].path;
	const inBig = notes.filter((n) => n.path.startsWith(`${bigFolder}/`) && n.path.split("/").length === 2 && !isFolderNote(n.path));
	inBig[0].size = hubChars; inBig[0].style = "big";
	inBig[1].size = LARGE[0]; inBig[1].style = "prose";
	notes.find((n) => !n.path.includes("/") && n.size === undefined).size = LARGE[1];
	const sizes = [...SIZES];
	for (let i = sizes.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [sizes[i], sizes[j]] = [sizes[j], sizes[i]]; }
	for (const n of notes) if (n.size === undefined) n.size = Math.round(sizes.pop() * (0.85 + 0.3 * r()));
	for (const n of notes) n.style ??= n.size === LARGE[1] ? "list" : pick(["prose", "prose", "outline", "outline", "outline", "list"]);
	const titles = notes.map((n) => n.path.split("/").pop().replace(/\.md$/, ""));
	const link = () => `[[${pick(titles)}]]`;
	const out = new Map();
	for (const n of notes) out.set(n.path, body(n));
	function body(n) {
		const parts = [];
		let len = 0;
		const push = (s) => { parts.push(s); len += s.length; };
		const linky = n.style === "big" || r() < 0.3;
		while (len < n.size) {
			const k = r();
			if (n.style === "prose") push(`${sentence(int(60, n.size > 20000 ? 900 : 200))}\n\n`);
			else if (n.style === "list") push(`- ${sentence(int(4, 30))}\n${r() < 0.3 ? `\t- ${sentence(int(3, 15))}\n` : ""}`);
			else if (k < (n.style === "big" ? 0.05 : 0.12)) push(`\n${"#".repeat(int(1, 3))} ${words(int(1, 6))}\n\n`);
			else if (k < 0.55) push(`- ${sentence(int(4, 25))}\n`);
			else push(`${sentence(int(10, 120))}\n\n`);
		}
		let text = parts.join("").replace(/^\n+/, "");
		// Exactly the size: cut at a space, end with a newline.
		if (text.length > n.size) { text = text.slice(0, n.size - 1); const sp = text.lastIndexOf(" "); if (sp > n.size * 0.9) text = text.slice(0, sp); text = `${text.trimEnd()}\n`; }
		return text;
		function sentence(w) {
			let s = words(w);
			if (linky && r() < 0.15) s += ` ${link()}`;
			return `${s[0].toUpperCase()}${s.slice(1)}.`;
		}
	}
	const big = notes.filter((n) => n.size > 50_000).sort((a, b) => b.size - a.size).map((n) => n.path);
	return { notes: out, hub: inBig[0].path, big, folderNotes: notes.map((n) => n.path).filter(isFolderNote) };
}

function isFolderNote(path) {
	const parts = path.split("/");
	return parts.length > 1 && parts[parts.length - 1] === `${parts[parts.length - 2]}.md`;
}

const CACHE = join(homedir(), "yaos-bench", "cache");
async function fetchPinned(repo, version, file, sha256) {
	const dst = join(CACHE, repo.replace("/", "__"), version, file);
	const ok = (buf) => createHash("sha256").update(buf).digest("hex") === sha256;
	if (existsSync(dst) && ok(readFileSync(dst))) return readFileSync(dst);
	const url = `https://github.com/${repo}/releases/download/${version}/${file}`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
	const buf = Buffer.from(await res.arrayBuffer());
	if (!ok(buf)) throw new Error(`${url}: sha256 ${createHash("sha256").update(buf).digest("hex")}, pinned ${sha256}`);
	mkdirSync(dirname(dst), { recursive: true });
	writeFileSync(dst, buf);
	return buf;
}

export async function writeVault(dir, seed, { plugins = true, hubChars, extraPlugins = [] } = {}) {
	const v = generate(seed, { hubChars });
	rmSync(dir, { recursive: true, force: true });
	for (const [p, t] of v.notes) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); }
	const ob = join(dir, ".obsidian");
	mkdirSync(join(ob, "snippets"), { recursive: true });
	const json = (p, o) => writeFileSync(join(ob, p), JSON.stringify(o, null, 2));
	json("app.json", { promptDelete: false, alwaysUpdateLinks: true, spellcheck: false, settingsPopoutWindow: false, showInlineTitle: true });
	json("core-plugins.json", CORE_PLUGINS);
	writeFileSync(join(ob, "snippets", "ShowStatusBar.css"), STATUS_SNIPPET);
	if (plugins) {
		json("appearance.json", { cssTheme: THEME.name, monospaceFontFamily: "", translucency: false, showRibbon: false, showViewHeader: false, enabledCssSnippets: ["ShowStatusBar"] });
		for (const [f, h] of Object.entries(THEME.sha256)) {
			mkdirSync(join(ob, "themes", THEME.name), { recursive: true });
			writeFileSync(join(ob, "themes", THEME.name, f), await fetchPinned(THEME.repo, THEME.version, f, h));
		}
		for (const p of PLUGINS) {
			mkdirSync(join(ob, "plugins", p.id), { recursive: true });
			for (const [f, h] of Object.entries(p.sha256)) writeFileSync(join(ob, "plugins", p.id, f), await fetchPinned(p.repo, p.version, f, h));
			writeFileSync(join(ob, "plugins", p.id, "data.json"), JSON.stringify(p.data, null, 2));
		}
		json("community-plugins.json", PLUGINS.map((p) => p.id));
	}
	const extra = extraPlugins.length ? await installExtraPlugins(dir, extraPlugins) : [];
	const manifest = { seed, hubChars: v.notes.get(v.hub).length, hub: v.hub, big: v.big, folderNotes: v.folderNotes, notes: v.notes.size, plugins: [...(plugins ? PLUGINS.map((p) => `${p.id}@${p.version}`) : []), ...extra] };
	writeFileSync(`${dir.replace(/\/+$/, "")}.json`, JSON.stringify(manifest, null, 1));
	return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
	const out = arg("--out");
	if (!out) { console.error("usage: gen-vault.mjs --seed n --out <dir> [--no-plugins]"); process.exit(2); }
	console.log(JSON.stringify(await writeVault(out, Number(arg("--seed", 1)), { plugins: !process.argv.includes("--no-plugins"), hubChars: arg("--hub-chars") ? Number(arg("--hub-chars")) : undefined, extraPlugins: arg("--extra-plugins", "").split(",").filter(Boolean) })));
}
