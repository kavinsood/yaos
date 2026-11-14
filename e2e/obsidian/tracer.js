// Injected into the Obsidian page over CDP (tracer.mjs install). Records, with timestamps, what happens underneath
// YAOS: MarkdownView setViewData/getViewData and the file load/unload methods (on the prototype, and on top of the
// instance wrappers YAOS installed before), every vault/adapter write, every CodeMirror transaction that changes a
// document, the workspace events and YAOS's host -> engine messages. window.__yt.events.
(() => {
	// Installed = the prototypes are patched (an install that found no open note patched nothing; it runs again).
	const again = !!window.__yt?.patched;
	const t0 = again ? window.__yt.t0 : performance.now();
	const yt = again ? window.__yt : { events: [], max: 20000, t0 };
	window.__yt = yt;
	const head = (s) => (typeof s === "string" ? `${s.length}:${JSON.stringify(s.slice(0, 40))}` : String(s));
	const stack = () => (new Error().stack ?? "").split("\n").slice(3, 9).map((l) => l.trim().replace(/^at /, "").replace(/\(?app:\/\/obsidian\.md\/|\(?plugin:/g, "").slice(0, 90)).join(" < ");
	const rec = (kind, o) => {
		const event = { t: Math.round(performance.now() - t0), kind, ...o };
		yt.events.push(event);
		// The DevTools target can detach before Obsidian's awaited quit tasks finish.
		// Persist checkpoint evidence in the native process before teardown destroys it.
		if (window.__yaosQuitTrace && (o.msg === "prepareQuit" || o.req === "prepareQuit")) {
			const fs = window.require("fs"), capture = window.__yaosQuitTrace;
			const fd = fs.openSync(capture.path, "a", 0o600);
			try { fs.writeSync(fd, JSON.stringify({ ...event, session: capture.session }) + "\n"); fs.fsyncSync(fd); }
			finally { fs.closeSync(fd); }
		}
		// The lifecycle runner installs a CDP binding: evidence leaves the renderer before a quit/kill destroys it.
		if (typeof window.__yaosTrace === "function") window.__yaosTrace(JSON.stringify(event));
		if (yt.events.length > yt.max) yt.events.splice(0, 1000);
	};
	yt.rec = rec;
	const leafOf = (view) => view?.leaf?.id ?? "?";
	// YAOS: every host -> engine request and its answer, and the binding slots on demand (window.__ys()).
	function hookYaos() {
		const rt = app.plugins.plugins.yaos?.controller?.runtime;
		if (rt) {
			const proto = Object.getPrototypeOf(rt);
			if (!proto.__ytHostRequests && typeof proto.onEngineRequest === "function") {
				proto.__ytHostRequests = true;
				const original = proto.onEngineRequest;
				proto.onEngineRequest = function (message) {
					if (message.t === "diskOps" || message.t === "saveViews") rec("yaos.hostRequest", {
						msg: message.t,
						ops: message.ops?.map((op) => ({ t: op.t, path: op.path, purpose: op.purpose, data: op.data?.t })),
						slots: [...this.bindings.slots.values()].map((s) => ({ path: s.view.path, state: s.state, pending: s.client?.pending })),
					});
					return original.call(this, message);
				};
			}
		}
		if (rt && !rt.__ytEngineEvents) {
			rt.__ytEngineEvents = true;
			const original = rt.onEngineEvent;
			rt.onEngineEvent = function (message) {
				if (message.t === "docRetarget") rec("yaos.retarget", { docId: message.docId, change: message.change,
					slots: [...this.bindings.slots.values()].map((s) => ({ path: s.view.path, state: s.state, docId: s.doc?.docId, held: !!s.held })) });
				return original.call(this, message);
			};
		}
		if (!rt?.engine || rt.engine.__yt) return rt ? "hooked already" : "no yaos runtime";
		const eng = rt.engine;
		eng.__yt = true;
		for (const m of ["request", "post"]) {
			const orig = eng[m].bind(eng);
			eng[m] = (b, ...a) => {
				const id = Math.random().toString(36).slice(2, 6);
				const leaf = app.workspace.getMostRecentLeaf()?.view;
				rec(`yaos.${m}`, { id, ...brief(b), view: leaf?.file?.path, editor: head(leaf?.editor?.getValue?.()) });
				const p = orig(b, ...a);
				if (m === "request") Promise.resolve(p).then((r) => { rec("yaos.res", { id, req: b?.t, path: b?.path, res: r?.t ?? typeof r, docId: r?.bind?.docId }); }, (e) => rec("yaos.err", { id, req: b?.t, e: String(e) }));
				return p;
			};
		}
		// `msg`, not `t`: rec's `t` is the timestamp.
		const brief = (b) => { const o = { msg: b?.t }; for (const k of ["path", "docId", "viewId", "uploadId", "from", "to", "version", "base", "seq", "after", "changes", "pending"]) if (b?.[k] !== undefined) o[k] = b[k]; if (b?.t === "bodyAttach") o.upload = b.editor; if (b?.t === "textChunk") o.units = b.bytes?.byteLength / 2; return o; };
		window.__ys = () => [...rt.bindings.slots.values()].map((s) => ({ state: s.state, doc: s.doc?.docId, docPath: s.doc?.path, viewPath: s.view?.path, bound: s.view?.isBound, unint: !!s.unintercept }));
		return "hooked";
	}


	// A live MarkdownView gives the prototypes.
	if (again) { yt.hookYaos = hookYaos; return `re-hooked: ${hookYaos()}`; }
	let mv = null;
	app.workspace.iterateAllLeaves((l) => { if (!mv && l.view?.getViewType?.() === "markdown" && l.view.editor) mv = l.view; });
	if (!mv) return "no markdown view open: open a note first";
	const viewProto = Object.getPrototypeOf(mv); // MarkdownView.prototype
	const patch = (obj, name, wrap) => { const orig = obj[name]; obj[name] = wrap(orig); };

	// View methods: one record per call, however many wrappers it passes. YAOS wraps view instances (own properties)
	// that keep the prototype method of the moment: an instance wrapped before this install never reaches the patched
	// prototype, so those instances get the same wrapper on top (outside YAOS's); a nested call is not recorded again.
	const viewRec = {
		setViewData: (orig) => function (data, clear) {
			return once(this, "setViewData", () => rec("setViewData", { leaf: leafOf(this), file: this.file?.path, clear, data: head(data), editorBefore: head(this.editor?.getValue?.()), stack: stack() }), () => orig.call(this, data, clear));
		},
		getViewData: (orig) => function () {
			let v;
			once(this, "getViewData", () => rec("getViewData", { leaf: leafOf(this), file: this.file?.path, dirty: this.dirty, data: head(v), stack: stack() }), () => (v = orig.call(this)), true);
			return v;
		},
	};
	for (const m of ["onLoadFile", "onUnloadFile", "save", "clear"]) {
		viewRec[m] = (orig) => function (...a) {
			return once(this, m, () => rec(m, { leaf: leafOf(this), file: this.file?.path, arg: a[0]?.path ?? undefined, editor: head(this.editor?.getValue?.()) }), () => orig.apply(this, a));
		};
	}
	const depth = new WeakMap(); // view -> method -> calls of it in progress (nested wrappers of one call)
	function once(view, m, record, call, after = false) {
		if (!depth.has(view)) depth.set(view, new Map());
		const dm = depth.get(view);
		const d = dm.get(m) ?? 0;
		dm.set(m, d + 1);
		try {
			if (d === 0 && !after) record();
			const r = call();
			if (d === 0 && after) record();
			return r;
		} finally { dm.set(m, d); }
	}
	for (const [m, wrap] of Object.entries(viewRec)) {
		let p = viewProto; while (p && !Object.prototype.hasOwnProperty.call(p, m)) p = Object.getPrototypeOf(p);
		if (p) patch(p, m, wrap);
	}
	app.workspace.iterateAllLeaves((l) => {
		const v = l.view;
		if (v?.getViewType?.() !== "markdown") return;
		for (const [m, wrap] of Object.entries(viewRec)) if (Object.prototype.hasOwnProperty.call(v, m)) patch(v, m, wrap);
	});
	const ad = app.vault.adapter;
	for (const m of ["write", "process", "append", "writeBinary", "rename", "remove", "trashLocal", "trashSystem"]) {
		if (typeof ad[m] !== "function") continue;
		patch(ad, m, (orig) => function (...a) {
			rec(`adapter.${m}`, { path: a[0], data: typeof a[1] === "string" ? head(a[1]) : typeof a[1], stack: stack() });
			return orig.apply(this, a);
		});
	}
	for (const m of ["modify", "process", "create", "rename", "delete", "trash"]) {
		patch(app.vault, m, (orig) => function (...a) {
			rec(`vault.${m}`, { path: a[0]?.path ?? a[0], data: typeof a[1] === "string" ? head(a[1]) : undefined, stack: stack() });
			return orig.apply(this, a);
		});
	}
	// CodeMirror: every document-changing transaction, with the file of the view it belongs to.
	const cmProto = Object.getPrototypeOf(mv.editor.cm);
	// Obsidian binds dispatch in the EditorView constructor. Wrapping its
	// prototype later misses native keyboard input; update receives the actual
	// transactions even for a dispatch callback captured before installation.
	patch(cmProto, "update", (orig) => function (transactions) {
		const before = this.state.doc.length;
		const r = orig.call(this, transactions);
		const after = this.state.doc.length;
		if (transactions.some((t) => t.docChanged)) {
			let file = "?", dirty = null; app.workspace.iterateAllLeaves((l) => { if (l.view?.editor?.cm === this) { file = `${l.id}:${l.view.file?.path}`; dirty = l.view.dirty === true; } });
			const ue = transactions.map((t) => t.isUserEvent("input") ? "input" : t.isUserEvent("delete") ? "delete" : "").join(",");
			rec("cm.update", { view: file, before, after, ue, dirty, transactions: transactions.length, head: head(this.state.doc.sliceString(0, 40)), stack: stack() });
		}
		return r;
	});
	patch(cmProto, "setState", (orig) => function (state) {
		const before = this.state?.doc.length ?? null;
		const r = orig.call(this, state);
		let file = "?"; app.workspace.iterateAllLeaves((l) => { if (l.view?.editor?.cm === this) file = `${l.id}:${l.view.file?.path}`; });
		rec("cm.setState", { view: file, before, after: this.state.doc.length, head: head(this.state.doc.sliceString(0, 40)), stack: stack() });
		return r;
	});
	for (const ev of ["file-open", "active-leaf-change", "layout-change"]) {
		app.workspace.on(ev, (x) => rec(`ws.${ev}`, { file: x?.path ?? x?.view?.file?.path }));
	}
	app.vault.on("modify", (f) => rec("vault-event.modify", { path: f.path }));
	yt.hookYaos = hookYaos;
	yt.patched = true;
	rec("tracer", { hook: hookYaos() });
	return "installed";
})();
