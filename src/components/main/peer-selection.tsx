import {
	createContext,
	type KeyboardEvent,
	type MouseEvent,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toastError } from "@/lib/errors";
import { setPeerAlias } from "@/lib/store/peers";
import { cn } from "@/lib/utils";
import { peerDisplayName } from "@/lib/utils/peer";
import type { Peer } from "@/type";
import { SELECTABLE_ROW_ATTR } from "./table";

const MAX_ALIAS_LENGTH = 64;
// The default double-click interval on macOS and Windows.
const SLOW_CLICK_DELAY_MS = 500;

type PeerSelection = {
	selectedId: string | null;
	editingId: string | null;
	select(id: string | null): void;
	startEdit(id: string): void;
	endEdit(): void;
};

const PeerSelectionContext = createContext<PeerSelection | null>(null);

export const PeerSelectionProvider = PeerSelectionContext.Provider;

const renameKey = () =>
	document.documentElement.dataset.platform === "macos" ? "Enter" : "F2";

export const usePeerSelection = (orderedIds: string[]): PeerSelection => {
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [editingId, setEditingId] = useState<string | null>(null);

	const select = useCallback((id: string | null) => setSelectedId(id), []);
	const startEdit = useCallback((id: string) => {
		setSelectedId(id);
		setEditingId(id);
	}, []);
	const endEdit = useCallback(() => setEditingId(null), []);

	useEffect(() => {
		if (selectedId && !orderedIds.includes(selectedId)) setSelectedId(null);
	}, [orderedIds, selectedId]);

	useEffect(() => {
		const onKeyDown = (e: globalThis.KeyboardEvent) => {
			if (editingId) return;

			const target = e.target as HTMLElement;
			const inRow = target.closest(`[${SELECTABLE_ROW_ATTR}]`);
			if (target !== document.body && !inRow) return;

			if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				if (orderedIds.length === 0) return;
				e.preventDefault();
				const index = selectedId ? orderedIds.indexOf(selectedId) : -1;
				const step = e.key === "ArrowDown" ? 1 : -1;
				const next =
					index === -1
						? 0
						: Math.min(Math.max(index + step, 0), orderedIds.length - 1);
				setSelectedId(orderedIds[next]);
				return;
			}

			if (!selectedId) return;

			if (e.key === renameKey()) {
				e.preventDefault();
				setEditingId(selectedId);
			} else if (e.key === "Escape") {
				setSelectedId(null);
			}
		};

		const onMouseDown = (e: globalThis.MouseEvent) => {
			if (editingId) return;

			const target = e.target as HTMLElement;
			if (target.closest(`[${SELECTABLE_ROW_ATTR}]`)) return;
			// Row menus render in a portal; using one keeps the selection.
			if (target.closest('[role="menu"]')) return;
			setSelectedId(null);
		};

		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("mousedown", onMouseDown);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("mousedown", onMouseDown);
		};
	}, [orderedIds, selectedId, editingId]);

	return useMemo(
		() => ({ selectedId, editingId, select, startEdit, endEdit }),
		[selectedId, editingId, select, startEdit, endEdit],
	);
};

type PeerNameProps = {
	peer: Peer;
};

export const PeerName = ({ peer }: PeerNameProps) => {
	const selection = useContext(PeerSelectionContext);
	const shown = peerDisplayName(peer) ?? "";
	const [optimistic, setOptimistic] = useState<string | null>(null);
	const slowClick = useRef<ReturnType<typeof setTimeout> | null>(null);

	const selected = selection?.selectedId === peer.endpointId;
	const editing = selection?.editingId === peer.endpointId;

	const cancelSlowClick = useCallback(() => {
		if (slowClick.current) clearTimeout(slowClick.current);
		slowClick.current = null;
	}, []);

	useEffect(() => setOptimistic(null), [shown]);
	useEffect(() => {
		if (!selected) cancelSlowClick();
	}, [selected, cancelSlowClick]);
	useEffect(() => cancelSlowClick, [cancelSlowClick]);

	const handleClick = (e: MouseEvent<HTMLSpanElement>) => {
		cancelSlowClick();
		// Only a single click on an already selected row starts a rename.
		if (!selection || !selected || e.detail > 1) return;

		slowClick.current = setTimeout(
			() => selection.startEdit(peer.endpointId),
			SLOW_CLICK_DELAY_MS,
		);
	};

	const save = async (next: string) => {
		setOptimistic(next);
		try {
			await setPeerAlias(peer.endpointId, next === peer.name ? null : next);
		} catch (e) {
			setOptimistic(null);
			toastError(e, "errors:error_updating_contact");
		}
	};

	const text = optimistic ?? shown;

	return (
		<span className="relative block min-w-0 flex-1">
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the rename key is the keyboard path. */}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: the rename key is the keyboard path. */}
			<span
				onClick={handleClick}
				onDoubleClick={cancelSlowClick}
				className={cn(
					"-mx-1 block truncate px-1 py-0.5",
					editing && "invisible",
				)}
			>
				{text}
			</span>
			{editing && selection && (
				<NameInput
					initial={text}
					placeholder={peer.name}
					onDone={(next) => {
						selection.endEdit();
						if (next && next !== shown) save(next);
					}}
				/>
			)}
		</span>
	);
};

type NameInputProps = {
	initial: string;
	placeholder?: string;
	/** `null` when cancelled. */
	onDone(value: string | null): void;
};

// Positioned over the hidden name so the table's column widths never change.
// The invisible copy of the value sizes the field, up to the cell's width.
const NameInput = ({ initial, placeholder, onDone }: NameInputProps) => {
	const { t } = useTranslation("common");
	const [value, setValue] = useState(initial);
	const done = useRef(false);

	const finish = (next: string | null) => {
		if (done.current) return;
		done.current = true;
		onDone(next);
	};

	const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "Enter") {
			e.preventDefault();
			finish(value.trim());
		} else if (e.key === "Escape") {
			e.stopPropagation();
			finish(null);
		}
	};

	return (
		<span className="absolute inset-y-0 -left-1 inline-grid max-w-[calc(100%+0.5rem)]">
			<span className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre px-1 py-0.5">
				{value || placeholder || " "}
			</span>
			<input
				// biome-ignore lint/a11y/noAutofocus: the rename was started by the user.
				autoFocus
				size={1}
				aria-label={t("name")}
				value={value}
				maxLength={MAX_ALIAS_LENGTH}
				placeholder={placeholder}
				onFocus={(e) => e.currentTarget.select()}
				onChange={(e) => setValue(e.target.value)}
				onBlur={() => finish(value.trim())}
				onKeyDown={handleKeyDown}
				onClick={(e) => e.stopPropagation()}
				className="col-start-1 row-start-1 w-full min-w-0 rounded-sm px-1 py-0.5 outline-none ring-1 ring-zephyr"
			/>
		</span>
	);
};
