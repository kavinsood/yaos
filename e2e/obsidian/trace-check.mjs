// Checks a tracer.js event log (window.__yt.events) against the notes' expected texts:
//  - attaches: every bodyAttach's editor upload must be as long as the expected text of the note its doc was opened
//    for (openDoc's answer names the doc). A different length is another file's text bound to the note.
//  - gaps: file loads (onLoadFile .. setViewData clear=true) with a workspace event in between, the window in which
//    a binding could see view.file = next while the editor still holds the previous note's text.
//  - gapOpens: YAOS openDoc requests for the file being loaded, sent before its text is in the editor (the bug's first
//    step: the binding takes the editor's text, another note's or none, for that file). YAOS's own workspace listener
//    runs before the tracer's, so such a request is recorded just before the event that caused it.
// Used by the experiments; `expected(path)` returns the note's expected text (or undefined: not checked).
export function checkTrace(events, expected) {
	const docPath = new Map();
	const uploads = new Map();
	const bad = [];
	let attaches = 0;
	let loads = 0;
	let gaps = 0;
	let gapOpens = 0;
	let loading = null;
	for (const e of events) {
		if (e.kind === "trace.session") {
			docPath.clear();
			uploads.clear();
			loading = null;
			continue;
		}
		if (e.kind === "yaos.res" && e.req === "openDoc" && e.res === "bind" && e.docId) docPath.set(e.docId, e.path);
		else if (e.kind === "yaos.post" && e.msg === "textChunk") uploads.set(e.uploadId, (uploads.get(e.uploadId) ?? 0) + (e.units ?? 0));
		else if (e.kind === "yaos.post" && e.msg === "bodyAttach") {
			attaches++;
			const path = docPath.get(e.docId);
			const want = path === undefined ? undefined : expected(path);
			const units = uploads.get(e.upload);
			if (want !== undefined && units !== want.length) bad.push({ kind: "attach-wrong-text", t: e.t, path, uploadUnits: units, wantUnits: want.length });
		} else if (e.kind === "onLoadFile") {
			loads++;
			loading = { at: e.t, file: e.file, events: 0 };
		} else if (loading && e.kind.startsWith("ws.")) loading.events++;
		else if (loading && e.kind === "yaos.request" && e.msg === "openDoc" && e.path === loading.file) gapOpens++;
		else if (loading && e.kind === "setViewData" && e.clear === true) {
			if (loading.events > 0) gaps++;
			loading = null;
		}
	}
	return { attaches, loads, gaps, gapOpens, bad };
}
