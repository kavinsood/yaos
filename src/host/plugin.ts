/**
 * YAOS plugin entry (main thread). Wires the Obsidian adapters, the engine
 * carrier (a Blob-URL worker started from this bundle's own source, see
 * bundleSource.ts), the HostRuntime (through YaosController) and the UI.
 * The engine only ever runs in that worker: when it cannot start or dies,
 * the runtime stops and says why (engineHost.ts). Loaded through entry.ts.
 */

import { Notice, Platform, Plugin } from "obsidian";
import { DesktopQuitGuard, type NativeQuitWindow } from "./desktopQuitGuard";
import { createWorkerHostTransport } from "../protocol/workerTransport";
import { workerScript } from "./bundleSource";
import { codeMirrorEditors, collabExtension } from "./collab";
import { ObsidianConfigDir } from "./configDir";
import type { EngineCarrier } from "./engineHost";
import { engineHashOracle } from "./hashOracle";
import { HostRuntime } from "./hostRuntime";
import type { VaultApi } from "./obsidianApi";
import { ObsidianVault } from "./obsidianVault";
import { ObsidianWorkspace } from "./obsidianWorkspace";
import { BrowserPlatform, browserClock, platformInfoFrom } from "./platform";
import { YaosController } from "./pluginController";
import { ObsidianSideFiles } from "./sideFiles";
import { hasLegacyLocalFields, loadLocalSettings, withLocal } from "./localSettings";
import { defaultDeviceName, sanitizeStoredData, type YaosUiHost } from "./ui/api";
import { errorMessage } from "./ui/format";
import { obsidianRequest } from "./ui/obsidianEnv";
import { resumePendingEnrollment, type ResumedEnrollment } from "./ui/pairFlow";
import { leaveGrant } from "./ui/pairing";
import { registerUi } from "./ui/registerUi";
import { LocalUndo, installLocalUndo, type NativeFiles } from "./localUndo";
import { LocalUndoModal } from "./ui/localUndoModal";
import { installFolderWatchers } from "./folderWatchers";

function resumedEnrollmentNotice(r: ResumedEnrollment | null): void {
	if (r?.ok) new Notice(`YAOS: this device is now paired with ${r.identity.host}.`);
	else if (r && r.final) new Notice(`YAOS: an interrupted pairing could not finish: ${errorMessage(r.error)}`, 8000);
	// Best effort and not awaited, so the engine start does not wait on the old server.
	if (r?.ok && r.replaced) leaveGrant(r.replaced, { request: obsidianRequest }).catch((err: unknown) => new Notice(`YAOS: ${errorMessage(err)}`, 9000));
}

/** The engine's carrier. Throws, with the reason, when the worker cannot be built (terminal: EngineHost). */
function workerCarrier(): EngineCarrier {
	if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL.createObjectURL !== "function") {
		throw new Error("this app cannot run background workers (Worker or Blob URLs are unavailable)");
	}
	const script = workerScript();
	if (script === null) throw new Error("the plugin's main.js is not the YAOS bundle, so it cannot start its background worker");
	let url: string | null = null;
	try {
		url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
		const worker = new Worker(url, { name: "yaos-engine" });
		const transport = createWorkerHostTransport(worker);
		const u = url;
		return {
			kind: "worker",
			transport,
			dispose: () => {
				transport.close();
				URL.revokeObjectURL(u);
			},
		};
	} catch (error) {
		if (url) URL.revokeObjectURL(url);
		throw new Error(`creating the background worker failed: ${errorMessage(error)}`);
	}
}

export default class YaosPlugin extends Plugin {
	private controller: YaosController | null = null;

	async onload(): Promise<void> {
		const app = this.app;
		const vaultApi: VaultApi = app.vault;
		const pluginDir = this.manifest.dir ?? `${app.vault.configDir}/plugins/${this.manifest.id}`;
		const clock = browserClock();
		const desktop = window as unknown as { electron: { remote: { getCurrentWindow(): NativeQuitWindow & { webContents: { session: { flushStorageData(): void } } } } } };
		const nativeWindow = Platform.isDesktopApp ? desktop.electron.remote.getCurrentWindow() : null;
		if (nativeWindow && typeof nativeWindow.webContents?.session?.flushStorageData !== "function") throw new Error("YAOS: desktop secret persistence is unavailable; sync was not started");
		if (Platform.isDesktopApp && Platform.isLinux) {
			const dispose = await installFolderWatchers(app.vault.adapter, (error) => {
				new Notice(`YAOS stopped because folder observation failed: ${errorMessage(error)}`, 15_000);
				void this.controller?.stop();
			});
			this.register(() => this.unloaded.then(dispose, dispose));
		}
		if (Platform.isDesktopApp) {
			const desktopAdapter = app.vault.adapter as unknown as { fsPromises: NativeFiles; getBasePath(): string };
			for (const method of ["stat", "mkdir", "copyFile", "open", "rename", "unlink", "readdir", "readFile", "writeFile"] as const) {
				if (typeof desktopAdapter.fsPromises?.[method] !== "function") throw new Error("YAOS: desktop local recovery is unavailable; sync was not started");
			}
			const undo = new LocalUndo(desktopAdapter.fsPromises, desktopAdapter.getBasePath(), pluginDir, () => clock.now(), undefined, Platform.isWin);
			const hook = installLocalUndo(desktopAdapter, undo, (error) => {
				new Notice(`YAOS blocked a save because its recovery copy failed: ${errorMessage(error)}`, 15_000);
				void this.controller?.stop();
			});
			this.register(() => { void this.unloaded.then(hook.dispose, hook.dispose); });
			this.addCommand({ id: "local-recovery", name: "Browse local recovery copies", callback: () => new LocalUndoModal(app, hook.store).open() });
		}
		// Main never hashes (DESIGN §d.2, §f.2): vault preconditions are hashed by the running engine. The vault
		// outlives runtimes (the controller makes a new one per start), so it asks whichever is live.
		let live: HostRuntime | null = null;
		const hashes = engineHashOracle((body) => (live ? live.engine.request(body) : Promise.reject(new Error("sync engine not running"))));
		const adapter: object = app.vault.adapter;
		const insensitive = "insensitive" in adapter ? adapter.insensitive : undefined;
		const caseInsensitive = typeof insensitive === "boolean" ? insensitive : Platform.isMacOS || Platform.isWin || Platform.isIosApp;
		const vault = new ObsidianVault(vaultApi, hashes, caseInsensitive);
		const configDir = new ObsidianConfigDir(vaultApi.adapter, app.vault.configDir);
		const sideFiles = new ObsidianSideFiles(vaultApi.adapter, pluginDir);
		const platform = new BrowserPlatform(platformInfoFrom(Platform, navigator as never, typeof Worker !== "undefined"), document, window, navigator);
		// A view first seen while its leaf loads is looked at again shortly (ObsidianWorkspace: `unsure`).
		const workspace = new ObsidianWorkspace(app.workspace, codeMirrorEditors, (fn) => void clock.setTimer(50, fn));
		this.registerEditorExtension(collabExtension());
		this.register(() => workspace.dispose());

		// identity-per-store §8: data.json holds what a twin may share; the per-install fields are in vault-local storage
		// (localSettings.ts), migrated once from an older data.json, which is then rewritten without them.
		const localStorage = { load: (k: string) => app.loadLocalStorage(k) as unknown, save: (k: string, v: unknown) => app.saveLocalStorage(k, v) };
		const raw: unknown = await this.loadData();
		const stored = sanitizeStoredData(raw);
		const data = withLocal(stored, loadLocalSettings(localStorage, raw, defaultDeviceName(Platform)));
		const controller = new YaosController(data, {
			makeRuntime: (identity, settings, ui, keys) =>
				(live = new HostRuntime({
					clock, vault, configDir, sideFiles, workspace, platform, identity, settings, ui, keys,
					createCarrier: workerCarrier,
					log: (line) => console.debug(`[yaos] ${line}`),
				})),
			saveData: (d) => this.saveData(d),
			notice: (_level, message, timeoutMs) => new Notice(message, timeoutMs),
			log: (line) => console.debug(`[yaos] ${line}`),
			clock,
			// obsidian.d.ts :458 (@since 1.11.4); undefined on an older app, which then holds no key (fail closed).
			secrets: (app as { secretStorage?: typeof app.secretStorage }).secretStorage ?? null,
			flushSecrets: nativeWindow ? () => nativeWindow.webContents.session.flushStorageData() : undefined,
			localStorage,
			stateDirs: { pluginDir, storeDirs: () => sideFiles.storeDirs() },
		});
		this.controller = controller;
		const quitGuard = nativeWindow ? new DesktopQuitGuard(nativeWindow, window, {
			prepare: () => controller.prepareQuit(),
			failed: () => { new Notice("YAOS couldn't finish saving. The app was not reloaded."); },
		}) : null;
		this.register(() => quitGuard?.dispose());
		// Obsidian does not await Plugin.onunload, but its quit Tasks explicitly keep the window alive. Complete
		// the editor saves and worker checkpoint there, before Electron destroys the worker's pending IDB writes.
		this.registerEvent(app.workspace.on("quit", (tasks) => {
			tasks.add(async () => {
				try {
					await controller.prepareQuit();
					quitGuard?.allowClose();
				} catch (error) {
					new Notice("YAOS couldn't finish saving. The window will stay open.");
					throw error;
				}
			});
		}));
		if (hasLegacyLocalFields(raw)) await controller.rewriteStoredData();

		const host: YaosUiHost = {
			app,
			pluginVersion: this.manifest.version,
			data: () => controller.data(),
			deviceId: () => controller.deviceId(),
			updateData: (mutate) => controller.updateData(mutate),
			status: () => controller.status(),
			runState: () => controller.runState(),
			onChange: (l) => controller.onChange(l),
			command: (c) => controller.command(c),
			restartEngine: () => controller.restartEngine(),
			brake: () => controller.brake(),
			markCreating: (vaultId) => controller.markCreating(vaultId),
			abandonCreating: (vaultId) => controller.abandonCreating(vaultId),
			rkChecksum: (secret) => controller.rkChecksum(secret),
			vaultKeyForQr: () => controller.vaultKeyForQr(),
			deviceCheck: (mode) => controller.deviceCheck(mode),
			writeDiagnosticsFile: async (name, text) => {
				const dir = `${pluginDir}/diagnostics`;
				if (!(await vaultApi.adapter.exists(dir))) await vaultApi.adapter.mkdir(dir);
				const path = `${dir}/${name.replace(/[\\/:]/g, "_")}`;
				await vaultApi.adapter.write(path, text);
				return path;
			},
		};
		this.register(registerUi(this, host));
		// Start after the vault index is complete (no flood of initial "create" events), and after one
		// retry of an enrollment the last session sent without seeing the answer (none: no request).
		app.workspace.onLayoutReady(() => {
			// identity-per-store §13: the identity-less layout's flat mirrors (state/outbox-*.bin, state/synced-*.bin) go;
			// their unsent edits are on disk, and the onboarding scan re-derives them. The engine deletes the yaos2: DBs.
			void sideFiles.removeLegacy().then((n) => n > 0 && console.debug(`[yaos] removed ${n} legacy mirror file(s)`), () => undefined);
			void resumePendingEnrollment(host, { request: obsidianRequest })
				.then(resumedEnrollmentNotice, () => undefined)
				.then(() => controller.start());
		});
	}

	/**
	 * Settles once the engine stopped after onunload. Obsidian calls onunload without awaiting it (Plugin.onunload is
	 * void), so the stop runs on; the build's plugin smoke (scripts/plugin-smoke.mjs) awaits this to check it.
	 */
	unloaded: Promise<void> = Promise.resolve();

	onunload(): void {
		const c = this.controller;
		this.controller = null;
		if (c) this.unloaded = c.stop();
	}
}
