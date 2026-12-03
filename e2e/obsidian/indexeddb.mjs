// Read-only failure artifact, captured over raw CDP. This observes storage; it is never an oracle or a scenario action.
import { writeFileSync } from "node:fs";

async function snapshotDatabase(name) {
	const db = await new Promise((resolve, reject) => {
		const request = indexedDB.open(name);
		request.onupgradeneeded = () => { request.transaction.abort(); reject(new Error(`database disappeared: ${name}`)); };
		request.onerror = () => reject(request.error);
		request.onsuccess = () => resolve(request.result);
	});

	async function encode(value) {
		if (value === undefined) return { $type: "undefined" };
		if (typeof value === "bigint") return { $type: "bigint", value: String(value) };
		if (typeof value === "number" && !Number.isFinite(value)) return { $type: "number", value: String(value) };
		if (value === null || typeof value !== "object") return value;
		if (value instanceof Date) return { $type: "Date", value: value.toISOString() };
		if (value instanceof ArrayBuffer || ArrayBuffer.isView(value) || value instanceof Blob) {
			const bytes = value instanceof Blob ? new Uint8Array(await value.arrayBuffer())
				: value instanceof ArrayBuffer ? new Uint8Array(value)
					: new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
			let binary = "";
			for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
			return { $type: value.constructor.name, base64: btoa(binary), ...(value instanceof Blob ? { mime: value.type } : {}) };
		}
		if (value instanceof Map) return { $type: "Map", entries: await Promise.all([...value].map(async ([k, v]) => [await encode(k), await encode(v)])) };
		if (value instanceof Set) return { $type: "Set", values: await Promise.all([...value].map(encode)) };
		if (Array.isArray(value)) return Promise.all(value.map(encode));
		return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await encode(v)])));
	}

	try {
		const names = [...db.objectStoreNames];
		if (!names.length) return { name, version: db.version, stores: [] };
		// All stores share one read transaction, so a worker commit cannot split this database's snapshot.
		const stores = await new Promise((resolve, reject) => {
			const tx = db.transaction(names, "readonly");
			const rows = names.map((storeName) => {
				const store = tx.objectStore(storeName);
				const row = { name: storeName, keyPath: store.keyPath, autoIncrement: store.autoIncrement,
					indexes: [...store.indexNames].map((n) => { const i = store.index(n); return { name: n, keyPath: i.keyPath, unique: i.unique, multiEntry: i.multiEntry }; }) };
				store.getAllKeys().onsuccess = (event) => { row.keys = event.target.result; };
				store.getAll().onsuccess = (event) => { row.values = event.target.result; };
				return row;
			});
			tx.oncomplete = () => resolve(rows);
			tx.onabort = () => reject(tx.error ?? new Error(`snapshot aborted: ${name}`));
			tx.onerror = () => reject(tx.error);
		});
		return { name, version: db.version, stores: await encode(stores) };
	} finally { db.close(); }
}

export async function saveIndexedDB(c, file) {
	try {
		const databases = await c.evaluate("indexedDB.databases()");
		const snapshot = { capturedAt: new Date().toISOString(), databases: [] };
		for (const { name } of databases) {
			if (name) snapshot.databases.push(await c.evaluate(`(${snapshotDatabase.toString()})(${JSON.stringify(name)})`));
		}
		writeFileSync(file, JSON.stringify(snapshot), { mode: 0o600 });
	} catch (e) {
		// Other evidence must survive a dead renderer or a storage failure too. A missing dump is explicit.
		writeFileSync(`${file}.err`, String(e), { mode: 0o600 });
	}
}
