/** Obsidian's desktop close handler force-destroys the window after three seconds unless the native close event
 * was prevented. Its renderer quit Tasks alone do not extend that deadline. Hold it while YAOS checkpoints. */
export interface NativeQuitWindow {
	on(name: "close", listener: (event: { preventDefault(): void }) => void): unknown;
	removeListener(name: "close", listener: (event: { preventDefault(): void }) => void): unknown;
}

export interface QuitPage {
	addEventListener(name: "beforeunload", listener: (event: BeforeUnloadEvent) => void): void;
	removeEventListener(name: "beforeunload", listener: (event: BeforeUnloadEvent) => void): void;
}

export class DesktopQuitGuard {
	private closing = false;
	private ready = false;
	private readonly nativeClose = (event: { preventDefault(): void }): void => {
		this.closing = true;
		if (!this.ready) event.preventDefault();
	};
	private readonly beforeUnload = (event: BeforeUnloadEvent): void => {
		// A reload has no native close event and must retain Obsidian's ordinary reload behavior. A second click
		// during a quit must still wait after Obsidian has removed its own beforeunload handler.
		if (this.closing && !this.ready) {
			event.preventDefault();
			// eslint-disable-next-line @typescript-eslint/no-deprecated -- Electron documents explicit returnValue for reliable native close cancellation.
			event.returnValue = "Saving...";
		}
	};

	constructor(private readonly native: NativeQuitWindow, private readonly page: QuitPage) {
		native.on("close", this.nativeClose);
		page.addEventListener("beforeunload", this.beforeUnload);
	}

	allowClose(): void { this.ready = true; }

	dispose(): void {
		this.native.removeListener("close", this.nativeClose);
		this.page.removeEventListener("beforeunload", this.beforeUnload);
	}
}
