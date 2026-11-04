/** The recorded native-close probe: a five-second quit task is killed at ~3 s without prevention, completes
 * at ~5 s when the native close event is prevented, then the renderer performs a second close. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DesktopQuitGuard, type NativeQuitWindow, type QuitPage } from "./desktopQuitGuard";

function harness() {
	const nativeListeners = new Set<(event: { preventDefault(): void }) => void>();
	const pageListeners = new Set<(event: BeforeUnloadEvent) => void>();
	const native: NativeQuitWindow = {
		on: (_name, listener) => nativeListeners.add(listener),
		removeListener: (_name, listener) => nativeListeners.delete(listener),
	};
	const page: QuitPage = {
		addEventListener: (_name, listener) => { pageListeners.add(listener); },
		removeEventListener: (_name, listener) => { pageListeners.delete(listener); },
	};
	const guard = new DesktopQuitGuard(native, page);
	const event = () => ({ prevented: false, returnValue: "", preventDefault() { this.prevented = true; } });
	const close = () => { const e = event(); for (const l of nativeListeners) l(e); return e; };
	const unload = () => { const e = event(); for (const l of pageListeners) l(e as unknown as BeforeUnloadEvent); return e; };
	return { guard, close, unload, nativeListeners, pageListeners };
}

test("a native close and repeated unloads wait until the checkpoint completes", () => {
	const h = harness();
	assert.equal(h.close().prevented, true);
	assert.equal(h.unload().prevented, true);
	assert.equal(h.close().prevented, true, "a second close cannot discard the pending checkpoint");
	assert.equal(h.unload().returnValue, "Saving...");
	h.guard.allowClose();
	assert.equal(h.close().prevented, false);
	assert.equal(h.unload().prevented, false);
});

test("a page reload without native close keeps its ordinary behavior", () => {
	assert.equal(harness().unload().prevented, false);
});

test("unloading the plugin removes both close listeners", () => {
	const h = harness();
	h.guard.dispose();
	assert.equal(h.nativeListeners.size, 0);
	assert.equal(h.pageListeners.size, 0);
});
