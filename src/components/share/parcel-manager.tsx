import { AnimatePresence, motion, type Variants } from "motion/react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMiddleEllipsis } from "@/lib/hooks/use-middle-ellipsis";
import type { Parcel } from "@/lib/store/parcels";
import { useHasActiveOutbound } from "@/lib/store/transfers";
import { cn } from "@/lib/utils";
import { mimeFromPath, mimeToFileIcon } from "@/lib/utils/file-icon";
import { basename } from "@/lib/utils/path";
import { HeroIcon } from "../hero-icon";
import { LucideIcon } from "../lucide-icon";
import { Button } from "../ui/button";
import { dialogSurface } from "./contact-search";

type ParcelManagerProps = {
	parcel?: Parcel | null;
	removing?: boolean;
	onBack?: () => void;
	onRemoveFiles?: (paths: string[]) => void;
};

type FileItemProps = {
	path: string;
	mime?: string;
	selectable: boolean;
	selecting: boolean;
	selected: boolean;
	onToggle: (path: string) => void;
};

const easeOutQuart = [0.25, 1, 0.5, 1] as const;

const container: Variants = {
	initial: { opacity: 0, transform: "translateY(12px)" },
	animate: {
		opacity: 1,
		transform: "translateY(0px)",
		transition: { duration: 0.2, ease: easeOutQuart, staggerChildren: 0.02 },
	},
	exit: {
		opacity: 0,
		transform: "translateY(-12px)",
		transition: { duration: 0.15 },
	},
};

const list: Variants = {
	animate: { transition: { staggerChildren: 0.01 } },
};

const item: Variants = {
	initial: { opacity: 0, transform: "translateY(8px)", filter: "blur(4px)" },
	animate: {
		opacity: 1,
		transform: "translateY(0px)",
		filter: "blur(0px)",
		transition: { duration: 0.2, ease: easeOutQuart },
	},
	exit: {
		opacity: 0,
		transform: "scale(0.95)",
		filter: "blur(4px)",
		transition: { duration: 0.15, ease: easeOutQuart },
	},
};

const actionsHidden = {
	opacity: 0,
	transform: "scale(0.95)",
	filter: "blur(2px)",
};
const actionsShown = { opacity: 1, transform: "scale(1)", filter: "blur(0px)" };

const FileItem = ({
	path,
	mime,
	selectable,
	selecting,
	selected,
	onToggle,
}: FileItemProps) => {
	const resolvedMime = mime || mimeFromPath(path);
	const iconName = mimeToFileIcon(resolvedMime);
	const label = basename(path);

	const displayText = useMiddleEllipsis({
		text: label,
		maxWidth: 320,
		font: "400 14px Geist, ui-sans-serif, system-ui, sans-serif",
	});

	const icon = (
		<span className="relative h-4 w-4 shrink-0">
			<LucideIcon
				className={cn(
					"h-4 w-4 opacity-80 transition-[opacity,transform] duration-200 [transition-timing-function:var(--ease-out-quart)]",
					selectable &&
						"group-hover:scale-85 group-hover:opacity-0 group-data-selecting:scale-85 group-data-selecting:opacity-0",
				)}
				name={iconName}
			/>
			{selectable && (
				<span
					className={cn(
						"absolute inset-0 flex scale-85 items-center justify-center rounded-[5px] border opacity-0 transition-[opacity,transform,background-color,border-color] duration-200 [transition-timing-function:var(--ease-out-quart)] group-hover:scale-100 group-hover:opacity-100 group-data-selecting:scale-100 group-data-selecting:opacity-100",
						selected
							? "border-zephyr bg-zephyr text-white"
							: "border-foreground/40",
					)}
				>
					{selected && (
						<HeroIcon name="check" iconStyle="micro" className="h-3 w-3" />
					)}
				</span>
			)}
		</span>
	);

	return (
		<motion.li variants={item} layout="position" exit="exit">
			{selectable ? (
				<label
					data-selecting={selecting || undefined}
					className="group -mx-2 flex w-[calc(100%+1rem)] cursor-pointer flex-row items-center gap-2 rounded-lg px-2 py-1 text-start transition-colors hover:bg-foreground/5 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
				>
					<input
						type="checkbox"
						className="sr-only"
						checked={selected}
						onChange={() => onToggle(path)}
					/>
					{icon}
					<span className="line-clamp-1">{displayText}</span>
				</label>
			) : (
				<div className="flex w-full flex-row items-center gap-2 text-start">
					{icon}
					<span className="line-clamp-1">{displayText}</span>
				</div>
			)}
		</motion.li>
	);
};

export const ParcelManager = ({
	parcel,
	removing = false,
	onBack,
	onRemoveFiles,
}: ParcelManagerProps) => {
	const { t } = useTranslation();
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	const sending = useHasActiveOutbound(parcel?.id);

	const files = useMemo(() => {
		return (
			parcel?.files?.slice().sort((a, b) => {
				if (a.mime === "folder" && b.mime !== "folder") return -1;
				if (a.mime !== "folder" && b.mime === "folder") return 1;
				return 0;
			}) || []
		);
	}, [parcel?.files]);

	const selectedPaths = files
		.filter((file) => selected.has(file.path))
		.map((file) => file.path);
	const selectable = onRemoveFiles !== undefined;
	const selecting = selectedPaths.length > 0;
	// Removing every file deletes the transfer, which must not happen mid-send.
	const blocked = sending && selectedPaths.length === files.length;

	const toggle = (path: string) => {
		setSelected((current) => {
			const next = new Set(current);
			if (!next.delete(path)) next.add(path);
			return next;
		});
	};

	const remove = () => {
		onRemoveFiles?.(selectedPaths);
		setSelected(new Set());
	};

	return (
		<motion.div
			className="space-y-4 p-4"
			variants={container}
			initial="initial"
			animate="animate"
			exit="exit"
		>
			<div className="flex items-center gap-x-2">
				<motion.div variants={item}>
					<Button
						variant="ghost"
						className={cn(
							"touch-hitbox edge-highlight h-10 w-10 rounded-full bg-background-popup/40 hover:bg-background-popup/40 active:scale-[0.97]",
							dialogSurface,
						)}
						glare
						onClick={onBack}
					>
						<HeroIcon name="chevron-left" className="h-6 w-6" />
					</Button>
				</motion.div>
				<motion.span variants={item} className="text-lg">
					{t("parcels:parcel_files_title")}
				</motion.span>
				<AnimatePresence>
					{selecting && (
						<motion.div
							initial={actionsHidden}
							animate={actionsShown}
							exit={actionsHidden}
							transition={{ duration: 0.2, ease: easeOutQuart }}
							className="ml-auto flex items-center gap-x-3"
						>
							<button
								type="button"
								className="text-muted text-sm transition-colors hover:text-foreground"
								onClick={() => setSelected(new Set())}
							>
								{t("common:cancel")}
							</button>
							<Button
								className="h-7 rounded-full bg-red-500 px-3 text-white hover:bg-red-600 active:scale-[0.97]"
								disabled={blocked || removing}
								onClick={remove}
							>
								{t("share:action_remove")}
							</Button>
						</motion.div>
					)}
				</AnimatePresence>
			</div>
			<AnimatePresence>
				{blocked && (
					<motion.p
						initial={actionsHidden}
						animate={actionsShown}
						exit={actionsHidden}
						transition={{ duration: 0.2, ease: easeOutQuart }}
						className="text-right text-muted text-xs"
					>
						{t("share:remove_all_blocked")}
					</motion.p>
				)}
			</AnimatePresence>
			<motion.ul variants={list} className="space-y-1 pl-2">
				<AnimatePresence mode="popLayout">
					{files.map((file) => (
						<FileItem
							key={file.path}
							path={file.path}
							mime={file.mime !== "unknown" ? file.mime : undefined}
							selectable={selectable}
							selecting={selecting}
							selected={selected.has(file.path)}
							onToggle={toggle}
						/>
					))}
				</AnimatePresence>
			</motion.ul>
		</motion.div>
	);
};
