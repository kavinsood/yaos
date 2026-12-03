/** Linux Obsidian 1.14.5/1.15.0 rename reparents files but leaves child fs.watch callbacks at old paths. */
interface FolderAdapter {
	files: Record<string, { type: string }>;
	watchers: Record<string, unknown>;
	rename(from: string, to: string): Promise<void>;
	startWatchPath(path: string): Promise<void>;
	stopWatchPath(path: string): void;
}
interface Hook {
	original: FolderAdapter["rename"];
	wrapped: FolderAdapter["rename"];
	handlers: Map<symbol, (error: unknown) => void>;
	ready: Promise<void>;
	drain: () => Promise<void>;
}
const HOOK = Symbol.for("yaos.nativeFolderWatchers");
const inside = (path: string, parent: string) => path === parent || path.startsWith(parent + "/");

/** Repair native event delivery, never poll files or infer their contents. Watches remain native after unload. */
export async function installFolderWatchers(adapter: object, onError: (error: unknown) => void): Promise<() => Promise<void>> {
	const a = adapter as FolderAdapter;
	if (!a.files || !a.watchers || typeof a.rename !== "function" || typeof a.startWatchPath !== "function" || typeof a.stopWatchPath !== "function") {
		throw new Error("Linux folder observation is unavailable; sync was not started");
	}
	let hook = Reflect.get(adapter, HOOK) as Hook | undefined;
	if (!hook) {
		const original = Reflect.get(a, "rename"), handlers = new Map<symbol, (error: unknown) => void>();
		let pending = Promise.resolve();
		const enqueue = (run: () => Promise<void>) => {
			const next = pending.then(run);
			pending = next.catch((error: unknown) => { for (const report of handlers.values()) report(error); });
			return next;
		};
		const ensure = async (paths: string[]) => {
			for (const path of paths) if (a.files[path]?.type === "folder" && !Object.prototype.hasOwnProperty.call(a.watchers, path)) await a.startWatchPath(path);
		};
		const ready = enqueue(async () => {
			// A folder may have moved while the plugin was disabled. Remove dead callback prefixes first.
			for (const path of Object.keys(a.watchers)) if (a.files[path]?.type !== "folder") a.stopWatchPath(path);
			await ensure(Object.keys(a.files));
		});
		const wrapped: FolderAdapter["rename"] = (from, to) => enqueue(async () => {
			const folders = Object.keys(a.files).filter((path) => inside(path, from) && a.files[path]?.type === "folder");
			await original.call(a, from, to);
			if (!folders.length) return;
			for (const path of Object.keys(a.watchers)) if (inside(path, from)) a.stopWatchPath(path);
			await ensure(folders.map((path) => to + path.slice(from.length)));
		});
		const drain = async () => {
			for (;;) { const current = pending; await current; if (current === pending) return; }
		};
		hook = { original, wrapped, handlers, ready, drain };
		a.rename = wrapped;
		Reflect.set(adapter, HOOK, hook);
	}
	const live = hook, token = Symbol();
	live.handlers.set(token, onError);
	const dispose = async () => {
		live.handlers.delete(token);
		await live.drain();
		if (!live.handlers.size) {
			if (a.rename === live.wrapped) a.rename = live.original;
			if (Reflect.get(adapter, HOOK) === live) Reflect.deleteProperty(adapter, HOOK);
		}
	};
	try { await live.ready; } catch (error) { await dispose(); throw error; }
	return dispose;
}
