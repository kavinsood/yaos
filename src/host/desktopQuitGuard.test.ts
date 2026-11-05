/** The recorded native-close probe: a five-second quit task is killed at ~3 s without prevention, completes
 * at ~5 s when the native close event is prevented, then the renderer performs a second close. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DesktopQuitGuard, type NativeQuitWindow, type QuitPage } from "./desktopQuitGuard";

function harness(prepare: () => Promise<void> = () => Promise.resolve()) {
	const nativeListeners = new Set<(event: { preventDefault(): void }) => void>();
	const pageListeners = new Set<(event: BeforeUnloadEvent) => void>();
	const enabled: boolean[] = [], failures: unknown[] = [];
	let reloads = 0, preparations = 0;
	const native: NativeQuitWindow = {
		on: (_name, listener) => nativeListeners.add(listener),
		removeListener: (_name, listener) => nativeListeners.delete(listener),
		setEnabled: value => { enabled.push(value); },
	};
	const page: QuitPage = {
		addEventListener: (_name, listener) => { pageListeners.add(listener); },
		removeEventListener: (_name, listener) => { pageListeners.delete(listener); },
		location: { reload: () => { reloads++; } },
	};
	const guard = new DesktopQuitGuard(native, page, {
		prepare: () => { preparations++; return prepare(); },
		failed: error => { failures.push(error); },
	});
	const event = () => ({ prevented: false, returnValue: "", preventDefault() { this.prevented = true; } });
	const close = () => { const e = event(); for (const l of nativeListeners) l(e); return e; };
	const unload = () => { const e = event(); for (const l of pageListeners) l(e as unknown as BeforeUnloadEvent); return e; };
	return { guard, close, unload, nativeListeners, pageListeners, enabled, failures,
		get reloads() { return reloads; }, get preparations() { return preparations; } };
}

function deferred() {
	let resolve!: () => void, reject!: (reason: unknown) => void;
	const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
	return { promise, resolve, reject };
}

test("a native close and repeated unloads wait until the checkpoint completes", () => {
	const h = harness();
	assert.equal(h.close().prevented, true);
	assert.equal(h.unload().prevented, true);
	assert.equal(h.close().prevented, true, "a second close cannot discard the pending checkpoint");
	assert.equal(h.unload().prevented, true);
	h.guard.allowClose();
	assert.equal(h.close().prevented, false);
	assert.equal(h.unload().prevented, false);
});

test("a native reload waits for one checkpoint with input disabled, then retries the actual reload", async () => {
	const pending = deferred(), h = harness(() => pending.promise);
	const first = h.unload();
	assert.equal(first.prevented, true);
	assert.equal(first.returnValue, "Saving...");
	assert.equal(h.unload().prevented, true);
	assert.equal(h.preparations, 1);
	assert.deepEqual(h.enabled, [false]);
	assert.equal(h.reloads, 0);
	pending.resolve();
	await pending.promise;
	assert.equal(h.reloads, 1);
	assert.deepEqual(h.enabled, [false, true]);
	assert.equal(h.unload().prevented, false);
});

test("a failed reload checkpoint keeps the page, re-enables input and permits a later retry", async () => {
	const pending = deferred(), h = harness(() => pending.promise), error = new Error("disk unavailable");
	h.unload();
	pending.reject(error);
	await pending.promise.catch(() => {});
	assert.equal(h.reloads, 0);
	assert.deepEqual(h.failures, [error]);
	assert.deepEqual(h.enabled, [false, true]);
	assert.equal(h.unload().prevented, true);
	assert.equal(h.preparations, 2);
});

test("a close during a reload checkpoint retains the native quit path instead of reloading", async () => {
	const pending = deferred(), h = harness(() => pending.promise);
	h.unload();
	assert.equal(h.close().prevented, true);
	pending.resolve();
	await pending.promise;
	assert.equal(h.reloads, 0);
	assert.equal(h.close().prevented, false);
});

test("disposing a pending reload re-enables the window and cannot later navigate it", async () => {
	const pending = deferred(), h = harness(() => pending.promise);
	h.unload();
	h.guard.dispose();
	assert.deepEqual(h.enabled, [false, true]);
	pending.resolve();
	await pending.promise;
	assert.equal(h.reloads, 0);
});

test("unloading the plugin removes both close listeners", () => {
	const h = harness();
	h.guard.dispose();
	assert.equal(h.nativeListeners.size, 0);
	assert.equal(h.pageListeners.size, 0);
});
