import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Parcel, useImportProgress } from "@/lib/store/parcels";
import { humanReadableSize } from "@/lib/utils";
import type { PeerInfo } from "@/type";
import { DicebearAvatar } from "../dicebear-avatar";
import { HeroIcon } from "../hero-icon";
import { MorphButton } from "../morph-button";
import { Button } from "../ui/button";
import { type ContentStatus, ShareContent } from "./share-content";

export type { ContentStatus };

interface ShareSectionProps {
	avatarVariants: Variants;
	parcel?: Parcel | null;
	avatarSeed?: string;
	contentStatus: ContentStatus;
	onContentStatusChange: (status: ContentStatus) => void;
	onDone?: () => void;
	onPush?: (peer: PeerInfo) => void;
	onCancel?: (endpointId: string) => void;
	updating?: boolean;
	updatingFiles?: number;
	removing?: boolean;
	onRemoveFiles?: (paths: string[]) => void;
}

const contentVariants = {
	initial: { transform: "translateY(-4px)", filter: "blur(4px)", opacity: 0 },
	visible: {
		transform: "translateY(0px)",
		filter: "blur(0px)",
		opacity: 1,
		transition: { delay: 0.14, bounce: 0, duration: 0.16 },
	},
	exit: { transform: "translateY(-4px)", filter: "blur(4px)", opacity: 0 },
};

const MORPH_TRANSITION = { duration: 0.2 };

const textMorphVariants: Variants = {
	initial: { opacity: 0, transform: "scale(0.9)", filter: "blur(2px)" },
	animate: { opacity: 1, transform: "scale(1)", filter: "blur(0px)" },
	exit: { opacity: 0, transform: "scale(0.9)", filter: "blur(2px)" },
};

const CONTENT_ENABLED = {
	opacity: 1,
	transform: "scale(1)",
	filter: "grayscale(0)",
};
const CONTENT_DISABLED = {
	opacity: 0.5,
	transform: "scale(0.97)",
	filter: "grayscale(1)",
};

export const ShareSection = ({
	avatarVariants,
	parcel,
	avatarSeed,
	contentStatus,
	onContentStatusChange,
	onDone,
	onPush,
	onCancel,
	updating = false,
	updatingFiles = 1,
	removing,
	onRemoveFiles,
}: ShareSectionProps) => {
	const [copied, setCopied] = useState(false);
	const importProgress = useImportProgress(parcel?.id);
	const importPercent = Math.round(importProgress * 100);

	const { t } = useTranslation(["common", "share"]);

	const copyTicket = async () => {
		if (!parcel?.ticket || copied) return;
		try {
			await writeText(parcel?.ticket || "");
			setCopied(true);
			setTimeout(() => {
				setCopied(false);
			}, 1000);
		} catch (_e) {
			// ignore
		}
	};

	const onFileCountClick = () => onContentStatusChange("parcel");

	return (
		<AnimatePresence mode="popLayout">
			<div className="z-10 flex h-full w-full flex-col overflow-hidden">
				<div className="h-full w-full overflow-hidden">
					<div
						className="flex h-20 flex-row items-center justify-between"
						data-tauri-drag-region
					>
						<div className="flex items-center gap-x-2 px-4">
							<motion.div
								layoutId="share-avatar"
								variants={avatarVariants}
								initial="initial"
								animate="visible"
								exit="exit"
								className="z-10 flex items-center justify-center"
								style={{ height: 48, width: 48 }}
							>
								<DicebearAvatar
									seed={avatarSeed || "sumseedyseed"}
									className="h-full w-full"
								/>
							</motion.div>
							<div>
								<motion.p
									layout="position"
									layoutId="share-header-title"
									className="text-sm"
									variants={avatarVariants}
									initial="initial"
									animate="visible"
									exit="exit"
								>
									<AnimatePresence mode="popLayout" initial={false}>
										<motion.span
											key={updating ? "importing" : "ready"}
											variants={textMorphVariants}
											initial="initial"
											animate="animate"
											exit="exit"
											transition={MORPH_TRANSITION}
											className="inline-block origin-left"
										>
											{t(
												updating ? "importing_new_files_title" : "share_title",
												{
													ns: "share",
												},
											)}
										</motion.span>
									</AnimatePresence>
								</motion.p>
								<motion.p
									layoutId="share-header-subtitle"
									className="whitespace-nowrap text-muted text-sm"
									layout="position"
									variants={avatarVariants}
									initial="initial"
									animate="visible"
									exit="exit"
								>
									<AnimatePresence mode="popLayout" initial={false}>
										<motion.span
											key={updating ? "importing" : "sharing"}
											variants={textMorphVariants}
											initial="initial"
											animate="animate"
											exit="exit"
											transition={MORPH_TRANSITION}
											className="inline-block origin-left"
										>
											{updating ? (
												<span className="tabular-nums">
													{t("share:status_importing")}{" "}
													{t("parcels:file_count", { count: updatingFiles })}
													{` · ${importPercent}%`}
												</span>
											) : (
												<>
													{t("peers:status_sharing")}{" "}
													<button
														type="button"
														onClick={onFileCountClick}
														className="cursor-pointer align-baseline hover:underline"
													>
														{t("parcels:file_count", {
															count: parcel?.totalFiles || 1,
														})}
													</button>
													{parcel?.size &&
														` · ${humanReadableSize(parcel.size || 0)}`}
												</>
											)}
										</motion.span>
									</AnimatePresence>
								</motion.p>
							</div>
						</div>
						<motion.div
							variants={contentVariants}
							initial="initial"
							animate="visible"
							exit="exit"
							className="flex flex-end items-center gap-2 pr-4"
						>
							<MorphButton
								contentKey={copied ? "cp-success" : "cp-reg"}
								onClick={copyTicket}
								disabled={updating}
								variant="ghost"
								glare
								className="touch-hitbox edge-highlight h-10 w-10 rounded-full bg-background-popup/40 shadow-lg backdrop-blur-lg hover:bg-background-popup/40 active:scale-[0.96]"
							>
								<div className="flex h-8 w-8 items-center justify-center">
									<HeroIcon
										name={copied ? "check" : "square-2-stack"}
										className="h-6 w-6"
									/>
								</div>
							</MorphButton>
						</motion.div>
					</div>
					<motion.div
						variants={contentVariants}
						initial="initial"
						animate="visible"
						exit="exit"
						className="h-[0.5px] bg-border-inv/10"
					/>
					<motion.div
						initial={false}
						animate={updating ? CONTENT_DISABLED : CONTENT_ENABLED}
						transition={{ type: "spring", duration: 0.35, bounce: 0 }}
						inert={updating}
					>
						<ShareContent
							parcel={parcel}
							contentStatus={contentStatus}
							onContentStatusChange={onContentStatusChange}
							onPush={onPush}
							onCancel={onCancel}
							removing={removing}
							onRemoveFiles={onRemoveFiles}
							className="h-96"
						/>
					</motion.div>
				</div>
				<motion.div
					className="h-12"
					variants={contentVariants}
					initial="initial"
					animate="visible"
					exit="exit"
				>
					<div className="h-[0.5px] bg-border-inv/10" />
					<div className="flex h-12 w-full items-center justify-end px-4">
						<Button
							onClick={onDone}
							className="btndef h-6 rounded-full bg-background-popup/80 text-foreground text-sm hover:bg-background-popup"
							variant="default"
						>
							{t("done")}
						</Button>
					</div>
				</motion.div>
			</div>
		</AnimatePresence>
	);
};
