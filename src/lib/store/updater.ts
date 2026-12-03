import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";

const INSTALLED_HOLD_MS = 1_500;

export type UpdateStatus =
	| "idle"
	| "checking"
	| "available"
	| "downloading"
	| "installing"
	| "installed"
	| "error";

interface UpdaterStore {
	status: UpdateStatus;
	version: string | null;
	downloaded: number;
	total: number | null;
	error: string | null;
	announcementDismissed: boolean;
	installFailed: boolean;

	check(): Promise<boolean>;
	dismissAnnouncement(): void;
	downloadAndInstall(): Promise<void>;
}

let pending: Update | null = null;

export const useUpdaterStore = create<UpdaterStore>((set, get) => ({
	status: "idle",
	version: null,
	downloaded: 0,
	total: null,
	error: null,
	announcementDismissed: false,
	installFailed: false,

	dismissAnnouncement: () => set({ announcementDismissed: true }),

	check: async () => {
		if (get().status === "checking") return false;

		const { status } = get();
		if (
			status === "downloading" ||
			status === "installing" ||
			status === "installed"
		) {
			return true;
		}

		set({ status: "checking", error: null, installFailed: false });

		try {
			const update = await check();

			if (!update) {
				pending = null;
				set({ status: "idle", version: null });
				return false;
			}

			pending = update;
			set({ status: "available", version: update.version });
			return true;
		} catch (exception) {
			console.error("[updater.check] Error:", exception);
			pending = null;
			set({ status: "error", error: String(exception) });
			return false;
		}
	},

	downloadAndInstall: async () => {
		const update = pending;
		if (!update) return;

		const { status } = get();
		if (
			status === "downloading" ||
			status === "installing" ||
			status === "installed"
		)
			return;

		set({
			status: "downloading",
			downloaded: 0,
			total: null,
			error: null,
			installFailed: false,
		});

		try {
			await update.downloadAndInstall((event) => {
				switch (event.event) {
					case "Started":
						set({ downloaded: 0, total: event.data.contentLength ?? null });
						break;
					case "Progress":
						set((state) => ({
							downloaded: state.downloaded + event.data.chunkLength,
						}));
						break;
					case "Finished":
						set({ status: "installing" });
						break;
				}
			});

			set({ status: "installed" });
			// Lets the success state show before the window goes away.
			await new Promise((resolve) => setTimeout(resolve, INSTALLED_HOLD_MS));
			await relaunch();
		} catch (exception) {
			console.error("[updater.downloadAndInstall] Error:", exception);
			set({ status: "error", error: String(exception), installFailed: true });
		}
	},
}));
