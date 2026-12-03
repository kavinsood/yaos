/** Native close has a three-second destroy deadline; native reload skips Obsidian's quit Tasks entirely.
 * Keep the worker alive until editor saves and its durable checkpoint have both completed. */
export interface NativeQuitWindow {
	on(name: "close", listener: (event: { preventDefault(): void }) => void): unknown;
	removeListener(name: "close", listener: (event: { preventDefault(): void }) => void): unknown;
	setEnabled(enabled: boolean): void;
}

/** Electron requires this field even though browsers deprecated it. Model its native event contract here:
 * https://www.electronjs.org/docs/latest/api/browser-window#event-close */
export interface NativeUnloadEvent {
	preventDefault(): void;
	returnValue: string;
}

export interface QuitPage {
	addEventListener(name: "beforeunload", listener: (event: NativeUnloadEvent) => void): void;
	removeEventListener(name: "beforeunload", listener: (event: NativeUnloadEvent) => void): void;
	readonly location: { reload(): void };
}

export interface ReloadCheckpoint {
	prepare(): Promise<void>;
	failed(error: unknown): void;
}

export class DesktopQuitGuard {
	private closing = false;
	private ready = false;
	private disposed = false;
	private reloading = false;
	private readonly nativeClose = (event: { preventDefault(): void }): void => {
		this.closing = true;
		if (!this.ready) event.preventDefault();
	};
	private readonly beforeUnload = (event: NativeUnloadEvent): void => {
		if (this.ready) return;
		event.preventDefault();
		// Electron explicitly requires returnValue for reliable cancellation with addEventListener.
		event.returnValue = "Saving...";
		if (!this.closing && !this.reloading) void this.checkpointReload();
	};

	constructor(private readonly native: NativeQuitWindow, private readonly page: QuitPage, private readonly checkpoint: ReloadCheckpoint) {
		native.on("close", this.nativeClose);
		page.addEventListener("beforeunload", this.beforeUnload);
	}

	allowClose(): void { this.ready = true; }

	private async checkpointReload(): Promise<void> {
		this.reloading = true;
		// No new input may land between the final flush and destruction of the old renderer.
		this.native.setEnabled(false);
		try {
			await this.checkpoint.prepare();
			if (this.disposed) return;
			this.ready = true;
			this.native.setEnabled(true);
			// A close requested during the checkpoint is completed by Obsidian's quit Tasks instead.
			if (!this.closing) this.page.location.reload();
		} catch (error) {
			if (!this.disposed) {
				this.native.setEnabled(true);
				this.checkpoint.failed(error);
			}
		} finally {
			this.reloading = false;
		}
	}

	dispose(): void {
		this.disposed = true;
		if (this.reloading) this.native.setEnabled(true);
		this.native.removeListener("close", this.nativeClose);
		this.page.removeEventListener("beforeunload", this.beforeUnload);
	}
}
