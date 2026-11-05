/** Desktop pre-overwrite journal. Native copy/fsync keeps note bytes off the JS/UI thread. */
export interface NativeHandle {
	sync(): Promise<void>;
	close(): Promise<void>;
}
export interface NativeFiles {
	stat(path: string): Promise<{ size: number; isFile(): boolean }>;
	mkdir(path: string, options: { recursive: true; mode?: number }): Promise<unknown>;
	copyFile(from: string, to: string, flags?: number): Promise<void>;
	open(path: string, flags: string): Promise<NativeHandle>;
	rename(from: string, to: string): Promise<void>;
	unlink(path: string): Promise<void>;
	readdir(path: string): Promise<string[]>;
	readFile(path: string, encoding: "utf8"): Promise<string>;
	writeFile(...args: unknown[]): Promise<unknown>;
}
export interface UndoEntry {
	readonly id: string;
	readonly path: string;
	readonly time: number;
	readonly size: number;
}
const ID = /^\d+-[a-z0-9]+$/;
const safePath = (p: string) => p.length > 0 && !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((v) => v === "" || v === "." || v === "..");
const code = (e: unknown) => e !== null && typeof e === "object" && "code" in e ? e.code : null;

/** A single queue serializes journal commits/pruning, including callers outside the adapter's queue. */
export class LocalUndo {
	private chain: Promise<unknown> = Promise.resolve();
	private seq = 0;
	private readonly dir: string;
	constructor(
		private readonly fs: NativeFiles,
		private readonly root: string,
		private readonly pluginDir: string,
		private readonly now: () => number,
		private readonly limits = { bytes: 256 * 1024 * 1024, entries: 200 },
		private readonly windowsDirectorySync = false,
	) {
		if (!safePath(pluginDir)) throw new Error("Invalid local recovery directory");
		if (limits.bytes < 1 || limits.entries < 1) throw new Error("Invalid local recovery capacity");
		this.dir = `${root}/${pluginDir}/undo`;
	}
	private serial<T>(run: () => Promise<T>): Promise<T> {
		const next = this.chain.then(run, run);
		this.chain = next.catch(() => undefined);
		return next;
	}
	private relative(absolute: string): string | null {
		// Windows native paths and getBasePath use backslashes; adapter writes are otherwise absolute.
		const path = absolute.split("\\").join("/"), root = this.root.split("\\").join("/").replace(/\/$/, "");
		if (!path.startsWith(`${root}/`)) return null;
		const p = path.slice(root.length + 1);
		if (!safePath(p)) throw new Error("Unsafe path in local recovery write");
		if (p === this.pluginDir || p.startsWith(`${this.pluginDir}/`)) return null;
		return p;
	}
	private async sync(path: string): Promise<void> {
		const handle = await this.fs.open(path, "r");
		try { await handle.sync(); } finally { await handle.close(); }
	}
	private async syncDir(path = this.dir): Promise<void> {
		try { await this.sync(path); } catch (e) {
			// Windows does not permit opening/fsyncing directories. Files themselves are always fsynced.
			if (!this.windowsDirectorySync || !["EPERM", "EISDIR", "EINVAL", "ENOTSUP"].includes(String(code(e)))) throw e;
		}
	}
	private async readEntries(): Promise<UndoEntry[]> {
		let names: string[];
		try { names = await this.fs.readdir(this.dir); } catch (e) { if (code(e) === "ENOENT") return []; throw e; }
		const entries: UndoEntry[] = [];
		for (const name of names) {
			if (!name.endsWith(".json") || !ID.test(name.slice(0, -5))) continue;
			const value: unknown = JSON.parse(await this.fs.readFile(`${this.dir}/${name}`, "utf8"));
			if (!value || typeof value !== "object") throw new Error(`Invalid recovery entry ${name}`);
			const v = value as Partial<UndoEntry>;
			if (v.id !== name.slice(0, -5) || typeof v.path !== "string" || !safePath(v.path) || typeof v.time !== "number" || !Number.isFinite(v.time) || typeof v.size !== "number" || !Number.isSafeInteger(v.size) || v.size < 0) throw new Error(`Invalid recovery entry ${name}`);
			const stat = await this.fs.stat(`${this.dir}/${v.id}.bin`);
			if (!stat.isFile() || stat.size !== v.size) throw new Error(`Incomplete recovery entry ${name}`);
			entries.push(v as UndoEntry);
		}
		return entries.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
	}
	list(): Promise<UndoEntry[]> { return this.serial(() => this.readEntries().then((rows) => rows.reverse())); }
	/** Native write stays blocked until both the preimage and its metadata are committed. */
	beforeWrite(absolute: string): Promise<void> {
		const path = this.relative(absolute);
		if (path === null) return Promise.resolve();
		return this.serial(async () => {
			let stat;
			try { stat = await this.fs.stat(absolute); } catch (e) { if (code(e) === "ENOENT") return; throw e; }
			if (!stat.isFile()) return;
			if (stat.size > this.limits.bytes) throw new Error("File exceeds the local recovery store capacity; overwrite blocked");
			const created = await this.fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
			if (typeof created === "string") {
				// Persist newly created directory entries as well as the final journal rename.
				let parent = this.dir;
				while (parent.length > this.root.length) {
					parent = parent.slice(0, parent.lastIndexOf("/"));
					await this.syncDir(parent);
				}
			}
			const rows = await this.readEntries();
			// Count interrupted writes too. Orphans consume capacity until inspected; a crash must never
			// let repeated retries grow the store without bound, or let cleanup erase another in-flight copy.
			let bytes = 0;
			const names = await this.fs.readdir(this.dir);
			let files = names.length;
			for (const name of names) bytes += (await this.fs.stat(`${this.dir}/${name}`)).size;
			const reserve = stat.size + 32768;
			while (rows.length && (files + 2 > this.limits.entries * 2 || bytes + reserve > this.limits.bytes)) {
				const old = rows.shift()!;
				const metaSize = (await this.fs.stat(`${this.dir}/${old.id}.json`)).size;
				// Metadata disappears first: a crash can leave only an unreferenced blob, never a missing committed blob.
				await this.fs.unlink(`${this.dir}/${old.id}.json`);
				await this.syncDir();
				await this.fs.unlink(`${this.dir}/${old.id}.bin`);
				bytes -= old.size + metaSize;
				files -= 2;
			}
			if (files + 2 > this.limits.entries * 2 || bytes + reserve > this.limits.bytes) throw new Error("Local recovery store is full; overwrite blocked");
			const time = this.now();
			const id = `${time}-${(++this.seq).toString(36)}${Math.random().toString(36).slice(2, 10)}`;
			const blob = `${this.dir}/${id}.bin`;
			await this.fs.copyFile(absolute, `${blob}.tmp`, 1); // COPYFILE_EXCL
			const copied = await this.fs.stat(`${blob}.tmp`);
			if (copied.size > stat.size) {
				await this.fs.unlink(`${blob}.tmp`);
				throw new Error("File changed while making its recovery copy; overwrite blocked");
			}
			await this.sync(`${blob}.tmp`);
			await this.fs.rename(`${blob}.tmp`, blob);
			const entry: UndoEntry = { id, path, time, size: copied.size };
			const meta = `${this.dir}/${id}.json`;
			await this.fs.writeFile(`${meta}.tmp`, JSON.stringify(entry), { flag: "wx", mode: 0o600 });
			await this.sync(`${meta}.tmp`);
			await this.fs.rename(`${meta}.tmp`, meta);
			await this.syncDir();
		});
	}
	/** Recover to a new sibling file under the journal lock; pruning cannot race its source read. */
	recoverCopy(id: string): Promise<string> {
		return this.serial(async () => {
			const entry = (await this.readEntries()).find((r) => r.id === id);
			if (!entry) throw new Error("Recovery copy is no longer available");
			const slash = entry.path.lastIndexOf("/"), parent = entry.path.slice(0, slash + 1);
			const name = entry.path.slice(slash + 1), dot = name.lastIndexOf(".");
			// Leave room for the recovery suffix within a filesystem's 255-byte component limit,
			// including four-byte Unicode characters; do not split UTF-16 surrogate pairs.
			const stem = Array.from(dot > 0 ? name.slice(0, dot) : name).slice(0, 32).join("");
			const ext = dot > 0 ? Array.from(name.slice(dot)).slice(0, 12).join("") : "";
			const path = `${parent}${stem} (YAOS recovery ${id})${ext}`;
			if (parent) await this.fs.mkdir(`${this.root}/${parent}`, { recursive: true });
			await this.fs.copyFile(`${this.dir}/${id}.bin`, `${this.root}/${path}`, 1);
			await this.sync(`${this.root}/${path}`);
			return path;
		});
	}
}

const HOOK = Symbol.for("yaos.localUndo");
interface HookState {
	store: LocalUndo;
	original: NativeFiles;
	wrapped: NativeFiles;
	handlers: Map<symbol, (e: unknown) => void>;
}
/** Only this adapter instance is wrapped. Reuse the journal across overlapping plugin unload/reload. */
export function installLocalUndo(adapter: object, store: LocalUndo, onError: (e: unknown) => void): { store: LocalUndo; dispose: () => void } {
	const a = adapter as { fsPromises?: NativeFiles };
	const original = a.fsPromises;
	if (!original || typeof original.writeFile !== "function") throw new Error("Desktop adapter cannot protect local overwrites");
	let state = Reflect.get(adapter, HOOK) as HookState | undefined;
	if (!state) {
		const handlers = new Map<symbol, (e: unknown) => void>();
		const wrapped = new Proxy(original, {
		get(target, key) {
			if (key === "writeFile") return async (...args: unknown[]) => {
				if (typeof args[0] !== "string") throw new Error("Unsupported desktop write path");
				try { await store.beforeWrite(args[0]); } catch (e) { for (const report of handlers.values()) report(e); throw e; }
				return target.writeFile(...args);
			};
			const value: unknown = Reflect.get(target, key);
			return typeof value === "function" ? (value.bind(target) as unknown) : value;
		},
		});
		state = { store, original, wrapped, handlers };
		a.fsPromises = wrapped;
		Reflect.set(adapter, HOOK, state);
	}
	const live = state, token = Symbol();
	live.handlers.set(token, onError);
	return { store: live.store, dispose: () => {
		live.handlers.delete(token);
		if (live.handlers.size === 0) {
			if (a.fsPromises === live.wrapped) a.fsPromises = live.original;
			if (Reflect.get(adapter, HOOK) === live) Reflect.deleteProperty(adapter, HOOK);
		}
	} };
}
