import assert from 'node:assert/strict';

// Native vault.create uses asynchronous writeFile: a never-downloaded file can
// appear before its bytes have finished arriving. This exception is confined to
// setup, to an exact prefix of the known fixture, and ends at its first complete
// observation. Seeded and already completed files remain strict at every poll.
export class InitialDownloadOracle {
	constructor(expected, initialPaths, validate) {
		this.expected = expected;
		this.complete = new Set(initialPaths);
		this.validate = validate;
	}
	observe(disk) {
		for (const path of this.complete) assert.ok(disk.has(path), 'established initial file disappeared: ' + path);
		let pending = disk.size !== this.expected.size;
		for (const [path, text] of disk) {
			assert.ok(this.expected.has(path), 'bootstrap introduces no unexplained file: ' + path);
			const wanted = this.expected.get(path);
			if (!this.complete.has(path) && text.length < wanted.length && wanted.startsWith(text)) {
				pending = true;
				continue;
			}
			this.validate(path, text);
			this.complete.add(path);
		}
		return !pending;
	}
}
