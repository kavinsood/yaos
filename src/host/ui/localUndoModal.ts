/** Device-local pre-overwrite copies remain accessible even with the sync engine stopped. */
import { Modal, Notice, Setting, type App } from "obsidian";
import type { LocalUndo, UndoEntry } from "../localUndo";
import { errorMessage, formatBytes } from "./format";

export class LocalUndoModal extends Modal {
	private busy = false;
	constructor(app: App, private readonly store: LocalUndo) { super(app); }
	onOpen(): void {
		this.setTitle("Local recovery copies");
		this.contentEl.createEl("p", { text: `YAOS keeps the previous bytes before a file is overwritten on this device. The store keeps up to 200 copies within ${formatBytes(256 * 1024 * 1024)}; older copies expire as space is needed. Recovery creates a new file beside the original. You can review it before copying anything back.` });
		void this.show();
	}
	private async show(): Promise<void> {
		const list = this.contentEl.createDiv();
		try {
			const entries = await this.store.list();
			if (!entries.length) list.createEl("p", { text: "No recovery copies yet." });
			for (const entry of entries) {
				new Setting(list).setName(entry.path)
					.setDesc(`${new Date(entry.time).toLocaleString()} · ${formatBytes(entry.size)}`)
					.addButton((b) => b.setButtonText("Recover a copy").onClick(() => { void this.recover(entry); }));
			}
		} catch (e) { list.createEl("p", { text: `Could not read recovery copies: ${errorMessage(e)}` }); }
	}
	private async recover(entry: UndoEntry): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		try {
			const path = await this.store.recoverCopy(entry.id);
			new Notice(`YAOS: recovered ${path}`, 12_000);
		} catch (e) { new Notice(`YAOS: recovery failed: ${errorMessage(e)}`, 12_000); }
		finally { this.busy = false; }
	}
	onClose(): void { this.contentEl.empty(); }
}
