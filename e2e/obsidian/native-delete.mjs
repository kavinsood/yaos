// Observe native input effects without issuing a save, write, delete or plugin call.
import { createHash } from 'node:crypto';

export const NATIVE_SAVE_READ_OBSERVER_SOURCE = `(() => {
		const state = window.__nativeSaveReads ??= { reads: new Map(), views: new WeakMap() };
		for (const leaf of app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (state.views.get(view) === view.getViewData) continue;
			const original = view.getViewData;
			const wrapped = function (...args) {
				const value = original.apply(this, args), stack = new Error().stack ?? '';
				if (typeof value === 'string' && (/\\.save\\b.*app\\.js:/.test(stack) || stack.includes('app://obsidian.md/app.js:1:2808553'))) {
					state.reads.set(this.file?.path, { sha256: window.require('crypto').createHash('sha256').update(value).digest('hex'), stack, time: performance.now() });
				}
				return value;
			};
			view.getViewData = wrapped;
			state.views.set(view, wrapped);
		}
		return true;
	})()`;

export async function observeNativeSaveReads(d) {
	return d.ev(NATIVE_SAVE_READ_OBSERVER_SOURCE);
}

export async function beginNativeDelete(d, path) {
	return d.ev(`(() => {
		if (window.__nativeDeleteObservation) throw new Error('delete observer already installed');
		const path = ${JSON.stringify(path)}, events = [], restores = [];
		const hash = s => window.require('crypto').createHash('sha256').update(s).digest('hex');
		const rec = (kind, extra = {}) => { const row = { seq: events.length, kind, path, time: performance.now(), ...extra }; events.push(row); return row; };
		const wrap = (obj, key, make) => {
			const own = Object.hasOwn(obj, key), original = obj[key], wrapped = make(original);
			obj[key] = wrapped;
			restores.push(() => {
				if (obj[key] !== wrapped) {
					// Closing/deleting a Markdown leaf disposes its view-owned method
					// wrappers. Never resurrect those wrappers on the retired view.
					const retiredView = key === 'getViewData' && !app.workspace.getLeavesOfType('markdown').some(l => l.view === obj);
					if (retiredView) { rec('observer.view-disposed', { method: key }); return; }
					throw new Error('delete observer changed during input: ' + key);
				}
				if (own) obj[key] = original; else delete obj[key];
			});
		};
		const views = app.workspace.getLeavesOfType('markdown').map(l => l.view).filter(v => v.file?.path === path);
		const precedingRead = window.__nativeSaveReads?.reads.get(path);
		if (precedingRead && views.some(v => v.saving || v.savePromise)) rec('read', { ...precedingRead, alreadyPending: true });
		for (const v of views) wrap(v, 'getViewData', original => function (...args) {
			const value = original.apply(this, args);
			if (this.file?.path === path && typeof value === 'string') rec('read', { sha256: hash(value), stack: new Error().stack });
			return value;
		});
		for (const key of ['write', 'trashLocal']) wrap(app.vault.adapter, key, original => function (...args) {
			if (key === 'write' && args[0] === app.vault.configDir + '/workspace.json') {
				const row = rec('queue.write', { nativePath: args[0] });
				const result = original.apply(this, args);
				Promise.resolve(result).then(() => rec('queue.write.complete', { start: row.seq }), error => rec('queue.write.failed', { start: row.seq, error: String(error) }));
				return result;
			}
			if (args[0] !== path) return original.apply(this, args);
			const row = rec(key, { ...(key === 'write' ? { sha256: hash(args[1]) } : {}), stack: new Error().stack });
			const result = original.apply(this, args);
			Promise.resolve(result).then(() => rec(key + '.complete', { start: row.seq }), error => rec(key + '.failed', { start: row.seq, error: String(error) }));
			return result;
		});
		window.__nativeDeleteObservation = { events, restores, views, rec };
		return true;
	})()`);
}

export async function finishNativeDelete(d) {
	return d.ev(`(async () => {
		const o = window.__nativeDeleteObservation;
		const drain = async () => {
			const [result] = await Promise.allSettled([app.vault.adapter.promise]);
			if (result.status === 'rejected') o.rec('queue.rejected', { error: String(result.reason) });
		};
		const deadline = Date.now() + 10_000;
		while (o.views.some(v => v.saving || v.savePromise)) {
			if (Date.now() > deadline) throw new Error('native save still pending after delete input');
			await Promise.allSettled(o.views.map(v => v.savePromise).filter(Boolean));
			await drain();
			await new Promise(resolve => requestAnimationFrame(resolve));
		}
		await drain();
		for (const restore of o.restores.reverse()) restore();
		delete window.__nativeDeleteObservation;
		return o.events;
	})()`);
}

// A native save reads its bytes before awaiting the adapter queue. A delete can
// join that queue first. Its later native write is a real re-creation input;
// its bytes must still equal the independently modeled, complete input text.
export function nativeDeleteRecreation(events, expected) {
	const hash = createHash('sha256').update(expected).digest('hex');
	const trash = events.find(e => e.kind === 'trashLocal');
	if (!trash) return null;
	const done = events.find(e => e.kind === 'trashLocal.complete' && e.start === trash.seq);
	for (const write of events.filter(e => e.kind === 'write' && e.seq > trash.seq)) {
		const read = events.find(e => e.kind === 'read' && e.seq < trash.seq && e.sha256 === hash && (/\.save\b.*app\.js:/.test(e.stack) || e.stack.includes('app://obsidian.md/app.js:1:2808553')));
		const complete = events.find(e => e.kind === 'write.complete' && e.start === write.seq);
		// The pinned 1.14.5 generator resumes save at this authenticated host
		// source position; 1.15.0 retains the async save frame across writeData.
		const nativeSave = /\.save\b.*app\.js:/.test(write.stack) || write.stack.includes('app://obsidian.md/app.js:1:2808857');
		if (read && done && complete && complete.seq > done.seq && write.sha256 === hash && nativeSave) return { read, trash, done, write, complete, expectedSha256: hash };
	}
	return null;
}
