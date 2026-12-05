import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useSetAtom } from "jotai";
import {
	type ForwardedRef,
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Drawer } from "vaul";
import type { ContentStatus } from "@/components/share/share-content";
import { errorMessage } from "@/lib/errors";
import { useStateRef } from "@/lib/hooks/use-state-ref";
import { shareDrawerAtom } from "@/lib/store/jotai";
import type { Parcel } from "@/lib/store/parcels";
import {
	getOutboundTransfer,
	pushParcelToPeer,
	transferKey,
} from "@/lib/store/transfers";
import { peerDisplayName } from "@/lib/utils/peer";
import type { ImportError, Peer, PeerInfo, ShareDrawerProps } from "@/type";
import { DynamicDrawer, type DynamicDrawerHandles } from "../dynamic-drawer";
import { ImportSection } from "./import";
import { SelectSection } from "./select";
import { ShareSection } from "./share";
import { ShareSingleSection } from "./share-single";

export type ShareState = "import" | "share" | "select";

export interface ShareDrawerHandle {
	present: () => void;
	dismiss: () => void;
	setShareState: (newState: ShareState) => void;
}

const MAX_VISIBLE_ROWS = 5;

export const ShareDrawer = forwardRef(
	(
		{
			peer,
			parcel: initialParcel,
			importingParcel: initialImportingParcel,
			onClose,
		}: ShareDrawerProps,
		ref: ForwardedRef<ShareDrawerHandle>,
	) => {
		const [importingFiles, setImportingFiles] = useState<number>(0);
		const [connecting, setConnecting] = useState(false);

		const [importingParcelId, setImportingParcelId, importingParcelIdRef] =
			useStateRef<number | null>(null);
		const [shareState, setShareState] = useStateRef<ShareState>(
			initialParcel && !peer ? "share" : "select",
		);
		const [parcel, setParcel, parcelRef] = useStateRef<Parcel | null>(null);
		const [contentStatus, setContentStatus] =
			useState<ContentStatus>("devices");

		const setShareDrawerData = useSetAtom(shareDrawerAtom);
		const { t } = useTranslation(["share"]);

		const drawerRef = useRef<DynamicDrawerHandles>(null);
		const initialPeerRef = useRef<Peer>(null);
		const didSetupListenersRef = useRef(false);
		const unlistenForShareReady = useRef<UnlistenFn>(null);
		const unlistenForImportError = useRef<UnlistenFn>(null);
		const pendingShareReadyRef = useRef<Parcel | null>(null);

		const present = () => drawerRef.current?.present();
		const dismiss = () => {
			drawerRef.current?.dismiss();
			onClose?.();
		};

		const handleOpenChange = (open: boolean) => {
			if (!open) onClose?.();
		};

		const clearState = () => {
			setImportingParcelId(null);
			setImportingFiles(0);
			setShareState("select");
			setContentStatus("devices");
			setShareDrawerData({ visible: false, data: undefined });
			initialPeerRef.current = null;
			pendingShareReadyRef.current = null;
		};

		const onPush = async (pushParcel: Parcel, peer: PeerInfo) => {
			setConnecting(true);
			try {
				return await pushParcelToPeer(pushParcel, peer);
			} finally {
				setConnecting(false);
			}
		};

		const onCancel = async (endpointId: string) => {
			const pid = parcelRef.current?.id;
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

		const onSelectParcel = async (parcel: Parcel) => {
			if (initialPeerRef.current) {
				const peerInfo: PeerInfo = {
					endpointId: initialPeerRef.current.endpointId,
					name: initialPeerRef.current.name,
				};

				const sent = await onPush(parcel, peerInfo);
				if (!sent) return;
			}

			setParcel(parcel);
			setShareState("share");
		};

		const startImport = (parcelId: number, totalFiles: number) => {
			setImportingParcelId(parcelId);
			setImportingFiles(totalFiles);
		};

		const onImport = (parcelId: number, totalFiles: number) => {
			startImport(parcelId, totalFiles);
			setShareState("import");
		};

		const onShareBack = () => {
			setShareState("select");
			setContentStatus("devices");
		};

		const completeImport = useCallback(async (completeParcel: Parcel) => {
			if (initialPeerRef.current) {
				const peerInfo: PeerInfo = {
					endpointId: initialPeerRef.current.endpointId,
					name: initialPeerRef.current.name,
				};

				const sent = await onPush(completeParcel, peerInfo);
				if (!sent) {
					setShareState("select");
					return;
				}
			}

			setParcel(completeParcel);
			setShareState("share");
		}, []);

		const listenForShareReady = useCallback(async () => {
			unlistenForShareReady.current = await listen<Parcel>(
				"share_ready",
				async (event) => {
					const completeParcel = event.payload;

					if (completeParcel.id !== importingParcelIdRef.current) {
						pendingShareReadyRef.current = completeParcel;
						return;
					}

					await completeImport(completeParcel);
				},
			);
		}, [completeImport]);

		const listenForImportError = useCallback(async () => {
			unlistenForImportError.current = await listen<ImportError>(
				"import_error",
				(event) => {
					const { parcelId, error } = event.payload;
					if (parcelId !== importingParcelIdRef.current) return;

					setImportingParcelId(null);
					setImportingFiles(0);
					setShareState("select");
					toast.error(errorMessage(error, "errors:import_failed"));
				},
			);
		}, []);

		const onEscapeKeyDown = (event: KeyboardEvent) => {
			if (shareState === "share" && contentStatus === "search") {
				event.preventDefault();
				setContentStatus("devices");
			}
		};

		const renderContent = () => {
			if (shareState === "share")
				return peer ? (
					<div className="py-6">
						<Drawer.Title className="sr-only">
							{t("sharing_with", { peer: peerDisplayName(peer) })}
						</Drawer.Title>
						<ShareSingleSection
							peer={peer}
							parcel={parcel}
							onDone={dismiss}
							onCancel={onCancel}
							onNavBack={onShareBack}
						/>
					</div>
				) : (
					<ShareSection
						parcel={parcel}
						contentStatus={contentStatus}
						onContentStatusChange={setContentStatus}
						onPush={onPush}
						onCancel={onCancel}
						onNavBack={onShareBack}
					/>
				);
			if (shareState === "import")
				return (
					<>
						<Drawer.Title className="sr-only">
							{t("importing_title")}
						</Drawer.Title>
						<ImportSection
							parcelId={importingParcelId}
							files={importingFiles}
							connecting={connecting}
						/>
					</>
				);
			return (
				<SelectSection
					connecting={connecting}
					maxVisibleRows={MAX_VISIBLE_ROWS}
					onImport={onImport}
					onSelectParcel={onSelectParcel}
				/>
			);
		};

		useImperativeHandle(ref, () => ({ present, dismiss, setShareState }));

		useEffect(() => {
			if (!didSetupListenersRef.current) {
				didSetupListenersRef.current = true;
				listenForShareReady();
				listenForImportError();
			}

			return () => {
				if (unlistenForShareReady.current) {
					unlistenForShareReady.current();
					unlistenForShareReady.current = null;
				}

				if (unlistenForImportError.current) {
					unlistenForImportError.current();
					unlistenForImportError.current = null;
				}
			};
		}, [listenForShareReady, listenForImportError]);

		useEffect(() => {
			if (initialParcel && !parcelRef.current) setParcel(initialParcel);
		}, [initialParcel]);

		useEffect(() => {
			if (peer) initialPeerRef.current = peer;
		}, [peer]);

		useEffect(() => {
			if (!initialImportingParcel) return;

			startImport(
				initialImportingParcel.id,
				initialImportingParcel.totalFiles || 0,
			);
		}, [initialImportingParcel]);

		// Recovers a "share_ready" that arrived before its parcel id was recorded,
		// or before the parent flipped us into the import state.
		useEffect(() => {
			if (shareState !== "import" || importingParcelId === null) return;

			const pending = pendingShareReadyRef.current;
			if (pending?.id !== importingParcelId) return;

			pendingShareReadyRef.current = null;
			completeImport(pending);
		}, [shareState, importingParcelId, completeImport]);

		return (
			<DynamicDrawer
				ref={drawerRef}
				viewKey={shareState}
				hideClose
				preventClose={shareState === "import"}
				className="max-w-[28rem]"
				contentClassName="px-2 pb-4"
				onOpenChange={handleOpenChange}
				onEscapeKeyDown={onEscapeKeyDown}
				onClosed={clearState}
			>
				{renderContent()}
			</DynamicDrawer>
		);
	},
);
