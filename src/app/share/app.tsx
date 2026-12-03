import { invoke } from "@tauri-apps/api/core";
import {
	type Event,
	emit,
	listen,
	type UnlistenFn,
} from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { platform } from "@tauri-apps/plugin-os";
import { MotionConfig, type Variants } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DropOverlay } from "@/components/drop";
import type { DynamicDrawerHandles } from "@/components/main/dynamic-drawer";
import { ActionDrawer } from "@/components/share/action-drawer";
import { ImportingSection } from "@/components/share/importing-section";
import {
	type ContentStatus,
	ShareSection,
} from "@/components/share/share-section";
import { UnselectedSection } from "@/components/share/unselected-section";
import { WarpContent } from "@/components/warp-overlay";
import { useStateRef } from "@/lib/hooks/use-state-ref";
import { useWindowDragDrop } from "@/lib/hooks/use-window-drag-drop";
import { hydrateFamilyStore } from "@/lib/store/family";
import { type Parcel, useParcelStore } from "@/lib/store/parcels";
import { hydratePeerStore } from "@/lib/store/peers";
import {
	getOutboundTransfer,
	pushParcelToPeer,
	transferKey,
} from "@/lib/store/transfers";
import { useUser } from "@/lib/store/user";
import type { ImportError, PeerInfo } from "@/type";

type ShareState = "import" | "share" | "unselected";

const avatarVariants: Variants = {
	initial: { filter: "blur(4px)", opacity: 0.75 },
	visible: { filter: "blur(0px)", opacity: 1 },
	exit: { filter: "blur(4px)", opacity: 0.75 },
};

export const App = () => {
	const [shareState, setShareState, shareStateRef] =
		useStateRef<ShareState>("unselected");
	const [parcel, setParcel, currentParcel] = useStateRef<Parcel | null>(null);
	const [
		importingParcel,
		setImportingParcel,
		importingParcelRef,
		setImportingParcelRef,
	] = useStateRef<Parcel | null>(null);
	const [contentStatus, setContentStatus, contentStatusRef] =
		useStateRef<ContentStatus>("devices");
	const [importFailed, setImportFailed, importFailedRef] = useStateRef(false);
	const [updating, setUpdating, updatingRef] = useStateRef(false);
	const [updatingFiles, setUpdatingFiles] = useState(1);
	const [removing, setRemoving] = useState(false);

	const { t } = useTranslation(["share", "common"]);

	const user = useUser();

	const didSetupListeners = useRef(false);
	const unlistenForImportStart = useRef<UnlistenFn>(null);
	const unlistenForTransferReady = useRef<UnlistenFn>(null);
	const unlistenForImportError = useRef<UnlistenFn>(null);
	const unlistenForUpdateError = useRef<UnlistenFn>(null);
	const unlistenForOpenParcel = useRef<UnlistenFn>(null);

	const currentSizeRef = useRef(0);

	const droppedFilesDrawerRef = useRef<DynamicDrawerHandles>(null);
	const droppedFilesRef = useRef<string[]>([]);
	const removeAllDrawerRef = useRef<DynamicDrawerHandles>(null);
	const actionDrawerOpenRef = useRef(false);
	const previousParcelRef = useRef<Parcel | null>(null);

	const importFiles = async (files: string[]) => {
		try {
			const parcl = await invoke<Parcel>("import", { files });
			setImportFailed(false);
			setImportingParcel(parcl);
			setShareState("import");
		} catch (exception) {
			console.error("[share] import failed", exception);
			setImportFailed(true);
			setShareState("import");
		}
	};

	const handleDrop = (files: string[]) => {
		if (shareStateRef.current === "unselected") {
			importFiles(files);
			return;
		}
		if (shareStateRef.current !== "share" || updatingRef.current) return;

		droppedFilesRef.current = files;
		actionDrawerOpenRef.current = true;
		droppedFilesDrawerRef.current?.present();
	};

	const dragging = useWindowDragDrop({ onDrop: handleDrop });

	const restoreParcel = () => {
		const previous = previousParcelRef.current;
		previousParcelRef.current = null;
		setUpdating(false);
		setRemoving(false);
		if (!previous) return;

		setParcel(previous);
		useParcelStore.getState().upsertParcel(previous);
	};

	const handleAddToTransfer = async () => {
		const files = droppedFilesRef.current;
		const previous = currentParcel.current;
		droppedFilesDrawerRef.current?.dismiss();
		if (!previous || files.length === 0) return;

		// Import progress divides by the parcel size, so count only the new files.
		useParcelStore.getState().upsertParcel({ id: previous.id, size: 0 });
		previousParcelRef.current = previous;
		setUpdatingFiles(files.length);
		setUpdating(true);

		try {
			await invoke<Parcel>("add_parcel_files", { parcel: previous, files });
		} catch (exception) {
			console.error("[share] add files failed", exception);
			restoreParcel();
		}
	};

	const handleStartNewTransfer = () => {
		const files = droppedFilesRef.current;
		droppedFilesDrawerRef.current?.dismiss();
		setContentStatus("devices");
		importFiles(files);
	};

	const handleDroppedFilesClosed = () => {
		droppedFilesRef.current = [];
		actionDrawerOpenRef.current = false;
	};

	const handleRemoveFiles = async (paths: string[]) => {
		const previous = currentParcel.current;
		if (!previous || paths.length === 0) return;

		if (paths.length >= (previous.files?.length ?? 0)) {
			actionDrawerOpenRef.current = true;
			removeAllDrawerRef.current?.present();
			return;
		}

		previousParcelRef.current = previous;
		setRemoving(true);
		setParcel({
			...previous,
			files: previous.files?.filter((file) => !paths.includes(file.path)),
		});

		try {
			await invoke<Parcel>("remove_parcel_files", {
				parcel: previous,
				files: paths,
			});
		} catch (exception) {
			console.error("[share] remove files failed", exception);
			restoreParcel();
		}
	};

	const handleRemoveAll = async () => {
		const id = currentParcel.current?.id;
		removeAllDrawerRef.current?.dismiss();
		if (id == null) return;

		await emit("ui:delete_parcel", id);
		try {
			await invoke("delete_imported_tag", { parcelId: id });
		} catch (exception) {
			console.error("[share] delete parcel failed", exception);
		}
		handleDone();
	};

	const handleRemoveAllClosed = () => {
		actionDrawerOpenRef.current = false;
	};

	const listenForTransferReady = useCallback(async () => {
		unlistenForTransferReady.current = await listen<Parcel>(
			"share_ready",
			(event: Event<Parcel>) => {
				const par = event.payload;

				if (par.id === importingParcelRef.current?.id) {
					setTimeout(() => {
						setShareState("share");
					}, 200);

					setParcel(par);
					previousParcelRef.current = null;
					setUpdating(false);
					setRemoving(false);
				}
			},
		);
	}, []);

	const listenForUpdateError = useCallback(async () => {
		unlistenForUpdateError.current = await listen<ImportError>(
			"parcel_update_error",
			(event) => {
				const { parcelId, error } = event.payload;
				if (parcelId !== previousParcelRef.current?.id) return;

				console.error("[share] parcel update failed", error);
				restoreParcel();
			},
		);
	}, []);

	const listenForOpenParcel = useCallback(async () => {
		unlistenForOpenParcel.current = await listen<Parcel>(
			"share:open_parcel",
			(event) => {
				const opened = event.payload;

				droppedFilesDrawerRef.current?.dismiss();
				removeAllDrawerRef.current?.dismiss();
				previousParcelRef.current = null;
				setUpdating(false);
				setRemoving(false);

				setImportingParcelRef(opened);
				setImportingParcel(opened);
				setParcel(opened);
				setImportFailed(false);
				setContentStatus("devices");
				setShareState("share");
			},
		);
	}, []);

	const listenForImportError = useCallback(async () => {
		unlistenForImportError.current = await listen<ImportError>(
			"import_error",
			(event) => {
				const { parcelId, error } = event.payload;
				if (parcelId !== importingParcelRef.current?.id) return;

				console.error("[share] import failed", error);
				setImportFailed(true);
			},
		);
	}, []);

	const listenForImportStart = useCallback(async () => {
		unlistenForImportStart.current = await listen<Parcel>(
			"import_start",
			(event) => {
				// quickly set importing ref to avoid import stuck issues, setting it only on setImportingParcel causes a race condition on small files.
				setImportingParcelRef(event.payload);

				setImportFailed(false);
				setImportingParcel(event.payload);
				setShareState("import");
			},
		);
	}, []);

	const handleDone = useCallback(async () => {
		try {
			await invoke("hide_window");

			setShareState("unselected");
			setContentStatus("devices");
			setImportFailed(false);
			currentSizeRef.current = 0;
		} catch (_) {
			// ignore
		}
	}, []);

	const handlePush = async (peer: PeerInfo) => {
		if (!currentParcel.current) return;
		await pushParcelToPeer(currentParcel.current, peer);
	};

	const handleCancel = async (endpointId: string) => {
		const pid = currentParcel.current?.id;
		if (pid == null) return;
		const key = transferKey(pid, endpointId);
		const outbound = getOutboundTransfer(key);
		if (!outbound) return;

		try {
			await invoke("cancel_share_request", { requestId: outbound.requestId });
		} catch (_e) {
			// ignore
		}
	};

	const renderContent = () => {
		if (shareState === "unselected")
			return (
				<UnselectedSection
					avatarVariants={avatarVariants}
					onClose={handleDone}
				/>
			);

		if (shareState === "import")
			return (
				<ImportingSection
					avatarVariants={avatarVariants}
					parcelId={importingParcel?.id}
					files={importingParcel?.totalFiles || 1}
					failed={importFailed}
				/>
			);

		return (
			<ShareSection
				avatarVariants={avatarVariants}
				avatarSeed={user?.endpointId}
				parcel={parcel}
				contentStatus={contentStatus}
				onContentStatusChange={setContentStatus}
				onDone={handleDone}
				onPush={handlePush}
				onCancel={handleCancel}
				updating={updating}
				updatingFiles={updatingFiles}
				removing={removing}
				onRemoveFiles={handleRemoveFiles}
			/>
		);
	};

	useEffect(() => {
		if (!didSetupListeners.current) {
			didSetupListeners.current = true;

			listenForImportStart();
			listenForTransferReady();
			listenForImportError();
			listenForUpdateError();
			listenForOpenParcel();
		}

		return () => {
			if (unlistenForImportStart.current) {
				unlistenForImportStart.current();
				unlistenForImportStart.current = null;
			}

			if (unlistenForImportError.current) {
				unlistenForImportError.current();
				unlistenForImportError.current = null;
			}

			if (unlistenForOpenParcel.current) {
				unlistenForOpenParcel.current();
				unlistenForOpenParcel.current = null;
			}

			if (unlistenForUpdateError.current) {
				unlistenForUpdateError.current();
				unlistenForUpdateError.current = null;
			}

			if (unlistenForTransferReady.current) {
				unlistenForTransferReady.current();
				unlistenForTransferReady.current = null;
			}
		};
	}, []);

	// The window lives hidden between shares, so every time it comes back the
	// peer lists are refetched rather than trusted from the last session.
	useEffect(() => {
		const hydrate = () => {
			hydratePeerStore().catch((e) => console.error("[share] peers", e));
			hydrateFamilyStore().catch((e) => console.error("[share] family", e));
		};

		hydrate();

		const unlisten = getCurrentWindow().onFocusChanged(
			({ payload: focused }) => {
				if (focused) hydrate();
			},
		);

		return () => {
			unlisten.then((fn) => fn());
		};
	}, []);

	useEffect(() => {
		const isMac = platform() === "macos";

		const handleGlobalKeyDown = async (event: KeyboardEvent) => {
			const modifier = isMac ? event.metaKey : event.ctrlKey;
			if (modifier && event.key === ",") {
				event.preventDefault();
				await invoke("show_main_window");
				await emit("open-settings");
				return;
			}

			// The drawer closes itself on Escape; the window must stay open.
			if (event.key !== "Escape" || dragging || actionDrawerOpenRef.current)
				return;

			if (shareStateRef.current === "import") {
				if (importFailedRef.current) {
					setImportFailed(false);
					setShareState("unselected");
				}
				return;
			}
			if (
				shareStateRef.current === "share" &&
				contentStatusRef.current !== "devices"
			) {
				setContentStatus("devices");
				return;
			}

			handleDone();
		};

		window.addEventListener("keydown", handleGlobalKeyDown);
		return () => {
			window.removeEventListener("keydown", handleGlobalKeyDown);
		};
	}, [handleDone, dragging]);

	const showDropOverlay =
		dragging &&
		(shareState === "unselected" || (shareState === "share" && !updating));

	return (
		<main className="h-full w-full macos-glass:rounded-3xl macos-glass:bg-background/70 macos-glass:backdrop-blur-xl">
			<div
				data-tauri-drag-region
				className="absolute top-0 right-0 left-0 z-20 h-4"
			/>
			<WarpContent active={showDropOverlay} className="h-full w-full">
				<MotionConfig transition={{ type: "spring", duration: 0.4, bounce: 0 }}>
					{renderContent()}
				</MotionConfig>
			</WarpContent>
			<DropOverlay
				visible={showDropOverlay}
				className="macos-glass:rounded-3xl"
			/>
			<ActionDrawer
				ref={droppedFilesDrawerRef}
				viewKey="dropped-files"
				title={t("dropped_files_title")}
				description={t("dropped_files_description")}
				secondaryLabel={t("start_new_transfer")}
				primaryLabel={t("add_to_transfer")}
				onSecondary={handleStartNewTransfer}
				onPrimary={handleAddToTransfer}
				onClosed={handleDroppedFilesClosed}
			/>
			<ActionDrawer
				ref={removeAllDrawerRef}
				viewKey="remove-all"
				title={t("remove_all_title")}
				description={t("remove_all_description")}
				secondaryLabel={t("common:cancel")}
				primaryLabel={t("remove_all_confirm")}
				destructive
				onSecondary={() => removeAllDrawerRef.current?.dismiss()}
				onPrimary={handleRemoveAll}
				onClosed={handleRemoveAllClosed}
			/>
		</main>
	);
};
