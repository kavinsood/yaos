// Real input for Obsidian over raw CDP: mouse presses at element centres, key events and text insertion, the way a
// person drives the app. Element lookup runs in the page; every action goes through Input.* (no element.click()).
import { connect } from "./cdp.mjs";

const MOD = process.platform === "darwin" ? 4 : 2; // CDP modifier bit: Meta on macOS, Ctrl elsewhere

export async function obsidian(title = "", { port } = {}) {
	const c = await connect({ title, port });
	// Each device is its own real window. Linux uses Openbox on the bench display; focus must come from the window
	// manager, so document.hasFocus() remains an observation rather than CDP focus emulation.
	await c.send("Page.bringToFront");
	const ev = (js) => c.evaluate(js);

	/** Centre of the first visible element matching `selector` whose innerText includes `text` (or any). */
	async function find(selector, text = "", { timeoutMs = 10_000 } = {}) {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			const r = await ev(`(() => {
				const want = ${JSON.stringify(text)};
				for (const el of document.querySelectorAll(${JSON.stringify(selector)})) {
					let b = el.getBoundingClientRect();
					if (b.width === 0 || b.height === 0) continue;
					if (want && !(el.innerText ?? el.value ?? "").includes(want)) continue;
					// Scrolled out of its pane (a person scrolls to it first): bring it into view, then measure.
					const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
					if (!(top && (top === el || el.contains(top)))) { el.scrollIntoView({ block: "center" }); b = el.getBoundingClientRect(); }
					return { x: b.left + b.width / 2, y: b.top + b.height / 2, text: (el.innerText ?? "").slice(0, 80) };
				}
				return null;
			})()`);
			if (r) return r;
			if (Date.now() > deadline) throw new Error(`not found: ${selector} ${JSON.stringify(text)}`);
			await sleep(100);
		}
	}
	async function clickAt(x, y, { clickCount = 1, modifiers = 0 } = {}) {
		await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, modifiers });
		await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount, modifiers });
		await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount, modifiers });
	}
	async function click(selector, text = "", opts = {}) {
		const p = await find(selector, text, opts);
		await clickAt(p.x, p.y, opts);
		return p;
	}
	const KEYS = {
		",": { key: ",", code: "Comma", keyCode: 188 },
		Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
		Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
		Escape: { key: "Escape", code: "Escape", keyCode: 27 },
		Tab: { key: "Tab", code: "Tab", keyCode: 9 },
		ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
		ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
		End: { key: "End", code: "End", keyCode: 35 },
		Home: { key: "Home", code: "Home", keyCode: 36 },
	};
	async function press(name, modifiers = 0) {
		const k = KEYS[name] ?? { key: name, code: `Key${name.toUpperCase()}`, keyCode: name.toUpperCase().charCodeAt(0) };
		const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers };
		await c.send("Input.dispatchKeyEvent", { type: modifiers ? "rawKeyDown" : "keyDown", ...base, ...(k.text && !modifiers ? { text: k.text } : {}) });
		await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
	}
	/** Types `text` one character at a time as key events (what CodeMirror sees from a keyboard). */
	async function type(text, { delayMs = 0 } = {}) {
		let first = true;
		for (const ch of text) {
			if (!first && delayMs) await sleep(delayMs);
			first = false;
			if (ch === "\n") await press("Enter");
			else {
				await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, unmodifiedText: ch });
				await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
			}
		}
	}
	async function insertText(text) { await c.send("Input.insertText", { text }); }
	/** Runs a command through the palette, as a user would: Cmd+P, type, Enter. */
	async function palette(query) {
		if (await ev(`!!document.querySelector(".prompt")`)) { await press("Escape"); await sleep(150); }
		await press("p", MOD);
		await find(".prompt-input");
		await insertText(query);
		// The suggestion that is exactly the command, not the top fuzzy match. Obsidian renders a plugin command as a
		// prefix span ("YAOS") and a name span; the ": " between them is CSS, so it is not in innerText.
		const deadline = Date.now() + 10_000;
		for (;;) {
			const p = await ev(`(() => {
				for (const el of document.querySelectorAll(".prompt .suggestion-item")) {
					const pre = el.querySelector(".suggestion-prefix")?.innerText.trim();
					const all = el.querySelector(".suggestion-title")?.innerText.trim() ?? el.innerText.trim();
					const name = pre ? \`\${pre}: \${all.slice(pre.length).trim()}\` : all;
					if (name !== ${JSON.stringify(query)}) continue;
					const b = el.getBoundingClientRect();
					return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
				}
				return null;
			})()`);
			if (p) { await clickAt(p.x, p.y); return; }
			if (Date.now() > deadline) throw new Error(`no palette command ${JSON.stringify(query)}`);
			await sleep(100);
		}
	}
	/**
	 * Closes every note as a person does: each tab focused (setup), then Mod+W. Not leaf.detach() or the palette's
	 * "Close current tab": Obsidian 1.14.5 (no plugins, no theme) then keeps the closed note's explorer row active, and
	 * a click on that row opens nothing until another file is opened.
	 */
	async function closeNotes() {
		for (let i = 0; i < 20; i++) {
			const left = await ev(`(() => { const l = app.workspace.getLeavesOfType("markdown")[0]; if (!l) return false; app.workspace.setActiveLeaf(l, { focus: true }); l.view.editor?.focus(); return true; })()`);
			if (!left) return;
			await press("w", MOD);
			await sleep(300);
		}
		throw new Error("notes still open after 20 Mod+W");
	}
	/** Clicks a file in the file explorer by its path (opens in the active leaf, like a plain click). */
	async function clickFile(path) {
		return click(`.nav-file-title[data-path=${JSON.stringify(path)}], .nav-folder-title[data-path=${JSON.stringify(path)}]`);
	}
	/** The active view's file path, its editor text and the file's text on disk. */
	async function state() {
		return ev(`(async () => {
			const v = app.workspace.activeLeaf?.view;
			const f = v?.file;
			const editor = v?.editor ? v.editor.getValue() : null;
			const disk = f ? await app.vault.adapter.read(f.path) : null;
			return { path: f?.path ?? null, viewType: v?.getViewType?.(), editor, disk, status: document.querySelector(".status-bar")?.innerText ?? "" };
		})()`);
	}
	return { c, ev, find, click, clickAt, press, type, insertText, palette, closeNotes, clickFile, state, MOD, close: () => c.close() };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
