// Real input for Obsidian over raw CDP: mouse presses at element centres, key events and text insertion, the way a
// person drives the app. Element lookup runs in the page; every action goes through Input.* (no element.click()).
import { connect } from "./cdp.mjs";
import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, openSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';

let pointerSequence = 0;
const pointerBridges = new WeakMap();

function persistDomObservation(c, type, data) {
	const source = c.recordingPath ?? process.env.YAOS_FINITE_PID_FILE;
	if (!source) return; // Protocol-only checks have no evidence directory.
	const fd = openSync(join(dirname(source), 'dom-input.ndjson'), 'a', 0o600);
	try {
		const bytes = Buffer.from(JSON.stringify({ atUtc: new Date().toISOString(), type, ...data }) + '\n');
		for (let offset = 0; offset < bytes.length;) { const size = writeSync(fd, bytes, offset, bytes.length - offset); if (size <= 0) throw new Error('DOM receipt write made no progress'); offset += size; }
		fsyncSync(fd);
	}
	finally { closeSync(fd); }
}

async function pointerBridge(c) {
	if (pointerBridges.has(c)) return pointerBridges.get(c);
	const state = { name: '__yaosPointer' + randomUUID().replaceAll('-', ''), pending: new Map(), closed: false };
	const unlisten = c.on(message => {
		if (message.method !== 'Runtime.bindingCalled' || message.params?.name !== state.name) return;
		let receipt;
		try { receipt = JSON.parse(message.params.payload); } catch { return; }
		if (!receipt || typeof receipt !== 'object') return;
		const action = state.pending.get(receipt.token);
		if (!action || !['pointerdown', 'pointerup'].includes(receipt.type)) return;
		try {
			if (typeof receipt.matched !== 'boolean' || receipt.trusted !== true) throw new Error('invalid native pointer acknowledgement');
			const record = { token: receipt.token, type: receipt.type, matched: receipt.matched, trusted: receipt.trusted, contextId: message.params.executionContextId };
			persistDomObservation(c, 'pointer.receipt', record);
			action.receipts.push(record);
		} catch (error) { action.error = error; }
	});
	try { await c.send('Runtime.enable'); await c.send('Runtime.addBinding', { name: state.name }); }
	catch (error) { unlisten(); throw error; }
	c.closed?.then(() => { state.closed = true; unlisten(); pointerBridges.delete(c); });
	pointerBridges.set(c, state);
	return state;
}

// This function executes in the page against the retained target. Only structural
// diagnostics leave the page: never input values, note contents or modal text.
function measureDomTarget(fractionX, fractionY) {
	const describe = e => e ? { tag: e.tagName, class: String(e.className?.baseVal ?? e.className ?? '').slice(0, 240), role: e.getAttribute?.('role') } : null;
	const rect = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
	const raw = this.getBoundingClientRect(), style = getComputedStyle(this);
	const diagnostic = { target: describe(this), rect: rect(raw), viewport: { width: window.innerWidth, height: window.innerHeight }, style: { display: style.display, visibility: style.visibility, opacity: style.opacity, pointerEvents: style.pointerEvents }, clips: [], focused: document.hasFocus(), active: describe(document.activeElement) };
	if (!this.isConnected) return { ok: false, reason: 'detached', diagnostic };
	let left = Math.max(0, raw.left), right = Math.min(window.innerWidth, raw.right), top = Math.max(0, raw.top), bottom = Math.min(window.innerHeight, raw.bottom), hidden = false;
	for (let ancestor = this; ancestor; ancestor = ancestor.parentElement) {
		const css = getComputedStyle(ancestor), b = ancestor.getBoundingClientRect();
		if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse' || Number(css.opacity) < .01) hidden = true;
		if (ancestor !== this && (css.overflowX !== 'visible' || css.overflowY !== 'visible')) {
			const clip = { left: b.left + ancestor.clientLeft, top: b.top + ancestor.clientTop, right: b.left + ancestor.clientLeft + ancestor.clientWidth, bottom: b.top + ancestor.clientTop + ancestor.clientHeight };
			if (css.overflowX !== 'visible') { left = Math.max(left, clip.left); right = Math.min(right, clip.right); }
			if (css.overflowY !== 'visible') { top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom); }
			diagnostic.clips.push({ node: describe(ancestor), ...clip });
		}
	}
	const x = left + (right - left) * fractionX, y = top + (bottom - top) * fractionY;
	const hit = right > left && bottom > top ? document.elementFromPoint(x, y) : null;
	diagnostic.visibleRect = { left, right, top, bottom }; diagnostic.point = { x, y }; diagnostic.hit = describe(hit);
	return { ok: !hidden && style.pointerEvents !== 'none' && raw.width > 0 && raw.height > 0 && right > left && bottom > top && !!hit && (hit === this || this.contains(hit)), reason: hidden ? 'hidden' : 'covered or outside viewport', point: { x, y }, diagnostic };
}

// Minimal's collapsed strip owns a real hoverable ::before region. Derive its
// dimensions from that CSS and verify its DOM owner before moving the pointer.
function tabRevealPoint() {
	const header = this.closest?.('.workspace-tab-header-container');
	if (!header || !document.body.classList.contains('minimal-focus-mode')) return null;
	const spacer = header.querySelector('.workspace-tab-header-spacer');
	if (!spacer) return null;
	const pseudo = getComputedStyle(spacer, '::before');
	if (pseudo.content === 'none' || pseudo.position !== 'absolute') return null;
	let anchor = spacer;
	while (anchor.parentElement && getComputedStyle(anchor).position === 'static') anchor = anchor.parentElement;
	const b = anchor.getBoundingClientRect(), width = parseFloat(pseudo.width), height = parseFloat(pseudo.height), left = parseFloat(pseudo.left), top = parseFloat(pseudo.top);
	if (![width, height, left, top].every(Number.isFinite) || width <= 0 || height <= 0) return null;
	const point = { x: b.left + left + width / 2, y: b.top + top + height / 2 }, hit = document.elementFromPoint(point.x, point.y);
	return hit && header.contains(hit) ? point : null;
}
/** Resolve an actual DOM node, measure it afresh after hover, and dispatch one native click.
 * Coordinates are an implementation detail of CDP Input, never caller-supplied pixels.
 * A moved/covered node or wrong pointer receiver fails; the action is never retried.
 */
export async function clickDomNode(c, expression, { timeoutMs = 10_000, clickCount = 1, modifiers = 0, button = "left", fractionX = .5, fractionY = .5, allowDetachOnPress = false, navigation = false } = {}) {
	if (![fractionX, fractionY].every(n => Number.isFinite(n) && n > 0 && n < 1)) throw new Error("DOM click fractions must be inside the target");
	const deadline = Date.now() + timeoutMs, token = `pointer-${++pointerSequence}-${randomUUID()}`;
	let objectId, bridge, stopNavigation, lastDiagnostic;
	const action = { receipts: [], error: null }, transition = { cleared: false, created: false, navigated: false };
	try {
		// Readiness polling sends no input and does not retry a failed action.
		for (;;) {
			const found = await c.send("Runtime.evaluate", { expression: `(${expression})`, returnByValue: false });
			if (found.exceptionDetails) throw new Error(found.exceptionDetails.exception?.description ?? found.exceptionDetails.text);
			objectId = found.result.objectId;
			if (found.result.subtype === "node" && objectId) break;
			if (objectId) { await c.send("Runtime.releaseObject", { objectId }); objectId = null; }
			if (Date.now() >= deadline) throw new Error(`DOM node not found: ${expression}`);
			await sleep(100);
		}
		await c.send("DOM.scrollIntoViewIfNeeded", { objectId });
		const measure = async () => {
			const measured = await c.send("Runtime.callFunctionOn", { objectId, returnByValue: true,
				functionDeclaration: `function(){return (${measureDomTarget.toString()}).call(this,${fractionX},${fractionY})}` });
			if (measured.exceptionDetails) throw new Error(measured.exceptionDetails.exception?.description ?? measured.exceptionDetails.text);
			return measured.result.value;
		};
		let revealed = false;
		const actionable = async () => {
			let previous;
			for (;;) {
				const measured = await measure(); lastDiagnostic = measured.diagnostic;
				if (measured.reason === 'detached') throw new Error('DOM click target detached before dispatch');
				if (measured.ok && previous && Math.abs(previous.x - measured.point.x) < .5 && Math.abs(previous.y - measured.point.y) < .5) return measured.point;
				previous = measured.ok ? measured.point : null;
				if (!measured.ok && !revealed) {
					const hover = await c.send('Runtime.callFunctionOn', { objectId, returnByValue: true, functionDeclaration: tabRevealPoint.toString() });
					if (hover.exceptionDetails) throw new Error('cannot inspect DOM hover affordance');
					if (hover.result.value) { await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...hover.result.value, modifiers }); revealed = true; persistDomObservation(c, 'hover.reveal', { token, point: hover.result.value }); }
				}
				if (Date.now() >= deadline) { const error = new Error(`DOM click target ${measured.reason}; actionability deadline`); error.domDiagnostics = lastDiagnostic; throw error; }
				await sleep(25);
			}
		};
		let point = await actionable();
		await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point, modifiers });
		point = await actionable();
		bridge = await pointerBridge(c); bridge.pending.set(token, action);
		if (navigation) {
			await c.send('Page.enable');
			const frameId = (await c.send('Page.getFrameTree')).frameTree.frame.id;
			stopNavigation = c.on(message => {
				if (message.method === 'Runtime.executionContextsCleared') transition.cleared = true;
				if (message.method === 'Runtime.executionContextCreated' && message.params?.context?.auxData?.isDefault && message.params.context.auxData.frameId === frameId) transition.created = true;
				if (message.method === 'Page.frameNavigated' && message.params?.frame?.id === frameId && !message.params.frame.parentId) transition.navigated = true;
			});
		}
		const installed = await c.send("Runtime.callFunctionOn", { objectId, returnByValue: true,
			functionDeclaration: `function() {
				const target=this, listener=e=>window[${JSON.stringify(bridge.name)}](JSON.stringify({token:${JSON.stringify(token)},type:e.type,matched:e.target===target || target.contains(e.target),trusted:e.isTrusted}));
				window[${JSON.stringify(token)}]={listener};
				for(const kind of ['pointerdown','pointerup']) window.addEventListener(kind,listener,true);
			}` });
		if (installed.exceptionDetails) throw new Error("could not record DOM pointer receivers");
		await c.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button, clickCount, modifiers });
		let detachedAfterPress = false;
		if (allowDetachOnPress) {
			const detached = await c.send("Runtime.callFunctionOn", { objectId, returnByValue: true, functionDeclaration: "function(){return !this.isConnected}" });
			if (detached.exceptionDetails) throw new Error("could not verify DOM removal after press");
			detachedAfterPress = detached.result.value === true;
		}
		await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button, clickCount, modifiers });
		// A right press can open the menu before release; its new DOM may receive
		// pointerup. The press must still target the exact requested node.
		// A known close control can remove itself on pointerdown. Only an explicitly
		// opted-in action whose exact node actually detached may omit its release receipt.
		const pressOnly = button === "right" || detachedAfterPress;
		for (;;) {
			if (action.error) throw action.error;
			const required = pressOnly ? action.receipts.filter(e => e.type === 'pointerdown') : action.receipts;
			if (required.some(e => !e.matched) || required.length > (pressOnly ? 1 : 2)) throw new Error('native click missed its DOM target; no retry');
			if (required.length === (pressOnly ? 1 : 2) && (!navigation || Object.values(transition).every(Boolean))) break;
			if (bridge.closed || Date.now() >= deadline) throw new Error('native click acknowledgement or navigation effect missing; no retry');
			await sleep(10);
		}
		if (navigation) persistDomObservation(c, 'navigation.confirmed', { token, ...transition });
		return { ...point, detachedAfterPress, receipts: action.receipts, navigation: navigation ? transition : null };
	} catch (error) {
		error.domDiagnostics ??= lastDiagnostic;
		persistDomObservation(c, 'target.failure', { token, message: error.message, diagnostics: error.domDiagnostics ?? null });
		throw error;
	} finally {
		stopNavigation?.(); bridge?.pending.delete(token);
		await c.send('Runtime.evaluate', { expression: `(()=>{const r=window[${JSON.stringify(token)}];if(r)for(const kind of ['pointerdown','pointerup'])window.removeEventListener(kind,r.listener,true);delete window[${JSON.stringify(token)}]})()`, returnByValue: true, timeout: 1000 }, undefined, { timeoutMs: 1000 }).catch(() => {});
		if (objectId) await c.send("Runtime.releaseObject", { objectId }, undefined, { timeoutMs: 1000 }).catch(() => {});
	}
}

const MOD = process.platform === "darwin" ? 4 : 2; // CDP modifier bit: Meta on macOS, Ctrl elsewhere

export async function obsidian(title = "", { port, recordDir } = {}) {
	const c = await connect({ title, port, recordDir });
	// Each device is its own real window. Linux uses Openbox on the bench display; focus must come from the window
	// manager, so document.hasFocus() remains an observation rather than CDP focus emulation.
	try { await c.send("Page.bringToFront"); }
	catch (error) { c.close(); throw error; }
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
	const clickNode = (expression, opts = {}) => clickDomNode(c, expression, opts);
	async function click(selector, text = "", opts = {}) {
		return clickNode(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(el=>{const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&(!${JSON.stringify(text)}||(el.innerText??el.value??'').includes(${JSON.stringify(text)}))})`, opts);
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
					return true;
				}
				return null;
			})()`);
			if (p) {
				await clickNode(`Array.from(document.querySelectorAll('.prompt .suggestion-item')).find(el=>{const pre=el.querySelector('.suggestion-prefix')?.innerText.trim();const all=el.querySelector('.suggestion-title')?.innerText.trim()??el.innerText.trim();return (pre?pre+': '+all.slice(pre.length).trim():all)===${JSON.stringify(query)}})`, { navigation: query === 'Reload app without saving' });
				return;
			}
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
	return { c, ev, find, click, clickNode, press, type, insertText, palette, closeNotes, clickFile, state, MOD, close: () => c.close() };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
