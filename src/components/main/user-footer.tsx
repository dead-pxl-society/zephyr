import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ColorRevealText } from "@/components/color-reveal-text";
import { DicebearAvatar } from "@/components/dicebear-avatar";
import { HeroIcon } from "@/components/hero-icon";
import { morphVariants } from "@/components/morph-button";
import { Spinner } from "@/components/ui/spinner";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { useUpdaterStore } from "@/lib/store/updater";
import { cn } from "@/lib/utils";
import type { User } from "@/type";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../ui/dropdown-menu";

const ANNOUNCE_DELAY_MS = 1_500;
const FAILURE_HOLD_MS = 10_000;
const MORPH_TRANSITION = { duration: 0.2 };

const textShown = { opacity: 1, transform: "scale(1)", filter: "blur(0px)" };
const textHidden = { opacity: 0, transform: "scale(0.9)", filter: "blur(2px)" };

// `instant` swaps without a morph: the announcement brings its own entrance.
const textMorphVariants: Variants = {
	initial: (instant: boolean) => (instant ? textShown : textHidden),
	animate: textShown,
	exit: (instant: boolean) =>
		instant ? { opacity: 0, transition: { duration: 0 } } : textHidden,
};

type UserFooterProps = {
	user: User | null;
};

export const UserFooter = ({ user }: UserFooterProps) => {
	const { t } = useTranslation("navigation");

	const navigate = useNavigate();

	const navToSettings = () => navigate("/settings");

	const [mdnsEnabled, setMdnsEnabled] = useState(true);
	const [menuOpen, setMenuOpen] = useState(false);

	const updateStatus = useUpdaterStore((s) => s.status);
	const updateVersion = useUpdaterStore((s) => s.version);
	const downloaded = useUpdaterStore((s) => s.downloaded);
	const total = useUpdaterStore((s) => s.total);
	const downloadAndInstall = useUpdaterStore((s) => s.downloadAndInstall);
	const announcementDismissed = useUpdaterStore((s) => s.announcementDismissed);
	const dismissAnnouncement = useUpdaterStore((s) => s.dismissAnnouncement);
	const installFailed = useUpdaterStore((s) => s.installFailed);
	const [announceReady, setAnnounceReady] = useState(false);
	const [failureDismissed, setFailureDismissed] = useState(false);

	const updateInstalled = updateStatus === "installed";
	const updateFailed = updateStatus === "error" && installFailed;

	const updateBusy =
		updateStatus === "downloading" ||
		updateStatus === "installing" ||
		updateInstalled;

	const updatePending =
		updateStatus === "available" || updateBusy || updateFailed;

	const announcing = announceReady && updatePending && !announcementDismissed;

	const downloadPercent =
		total && total > 0
			? Math.min(100, Math.round((downloaded / total) * 100))
			: null;

	const updateStateLabel = updateInstalled
		? t("updater:installed")
		: updateFailed
			? t("updater:install_failed")
			: updateStatus === "installing"
				? t("updater:action_installing")
				: downloadPercent === null
					? t("updater:action_downloading")
					: t("updater:action_downloading_percent", {
							percent: downloadPercent,
						});

	const showFailure = updateFailed && !failureDismissed;
	const showUpdateState = updateBusy || showFailure;
	const indicatorKey = updateInstalled
		? "installed"
		: updateFailed
			? "failed"
			: "progress";
	const statusKey = showUpdateState
		? updateStatus === "error"
			? "failed"
			: updateStatus
		: announcing
			? "announcement"
			: "discovery";
	const instantTextSwap = statusKey === "announcement";
	const highlighted = announcing || showUpdateState;

	const copyEndpointTicket = async () => {
		try {
			const ticket = await invoke<string>("endpoint_ticket");
			await writeText(ticket || "");
			toast.success(t("common:ticket_copied"));
		} catch {
			toast.error(t("errors:ticket_copy"));
		}
	};

	const toggleMdns = async () => {
		const next = !mdnsEnabled;
		setMdnsEnabled(next);
		try {
			await invoke(next ? "enable_mdns_cmd" : "disable_mdns_cmd");
		} catch (e) {
			setMdnsEnabled(!next);
			console.log(JSON.stringify(e));
		}
	};

	useEffect(() => {
		invoke<boolean>("mdns_enabled_cmd").then(setMdnsEnabled);
	}, []);

	useEffect(() => {
		if (updateStatus !== "available" || announcementDismissed) return;
		const timeout = setTimeout(() => setAnnounceReady(true), ANNOUNCE_DELAY_MS);
		return () => clearTimeout(timeout);
	}, [updateStatus, announcementDismissed]);

	useEffect(() => {
		if (!updateFailed) return;
		setFailureDismissed(false);
		const timeout = setTimeout(
			() => setFailureDismissed(true),
			FAILURE_HOLD_MS,
		);
		return () => clearTimeout(timeout);
	}, [updateFailed]);

	const onMenuOpenChange = (open: boolean) => {
		setMenuOpen(open);
		if (!open) return;
		if (updatePending) dismissAnnouncement();
		if (updateFailed) setFailureDismissed(true);
	};

	return (
		<TooltipProvider delayDuration={1000} skipDelayDuration={500}>
			<DropdownMenu
				modal={false}
				open={menuOpen}
				onOpenChange={onMenuOpenChange}
			>
				<DropdownMenuTrigger
					className="group"
					data-announce={highlighted || undefined}
				>
					<div className="absolute bottom-0 w-full px-1">
						<div
							className={cn(
								"pill-surface flex w-full flex-row items-center rounded-full p-1",
								menuOpen
									? "glass-pill"
									: "group-hover:before:bg-white/50 dark:group-hover:before:bg-white/6",
							)}
						>
							<div className="flex flex-1 flex-row items-center gap-x-1">
								<div className="relative h-10 w-10 shrink-0 transition-transform [transition-timing-function:var(--ease-out-cubic)] group-hover:scale-80 group-data-[state=open]:scale-80 group-data-announce:scale-80">
									<DicebearAvatar
										seed={user?.endpointId}
										className="h-10 w-10"
									/>
									<AnimatePresence>
										{showUpdateState && (
											<motion.div
												aria-hidden
												initial={{ opacity: 0 }}
												animate={{ opacity: 1 }}
												exit={{ opacity: 0 }}
												transition={{ duration: 0.15 }}
												className="absolute inset-0 flex items-center justify-center rounded-full bg-black/30 text-white"
											>
												<AnimatePresence mode="popLayout" initial={false}>
													<motion.span
														key={indicatorKey}
														variants={morphVariants}
														initial="initial"
														animate="animate"
														exit="exit"
														transition={MORPH_TRANSITION}
														className="flex"
													>
														{updateInstalled ? (
															<HeroIcon
																name="check"
																iconStyle="micro"
																className="size-5"
															/>
														) : updateFailed ? (
															<HeroIcon
																name="close"
																iconStyle="micro"
																className="size-5"
															/>
														) : (
															<Spinner className="size-5" />
														)}
													</motion.span>
												</AnimatePresence>
											</motion.div>
										)}
									</AnimatePresence>
								</div>
								<div className="relative flex flex-col">
									<Tooltip>
										<TooltipTrigger asChild>
											<p className="absolute max-w-[128px] translate-x-1 truncate text-sm transition-transform [transition-timing-function:var(--ease-out-cubic)] group-hover:-translate-x-0 group-hover:-translate-y-2 group-hover:text-xs group-data-[state=open]:-translate-x-0 group-data-announce:-translate-x-0 group-data-[state=open]:-translate-y-2 group-data-announce:-translate-y-2 group-data-[state=open]:text-xs group-data-announce:text-xs">
												{user?.name}
											</p>
										</TooltipTrigger>
										<TooltipContent>
											<p>{user?.name}</p>
										</TooltipContent>
									</Tooltip>
									<p className="translate-y-2 text-muted text-sm opacity-0 transition-opacity [transition-timing-function:var(--ease-out-cubic)] group-hover:text-xs group-hover:opacity-100 group-data-[state=open]:text-xs group-data-announce:text-xs group-data-[state=open]:opacity-100 group-data-announce:opacity-100">
										<AnimatePresence
											mode="popLayout"
											initial={false}
											custom={instantTextSwap}
										>
											<motion.span
												key={statusKey}
												custom={instantTextSwap}
												variants={textMorphVariants}
												initial="initial"
												animate="animate"
												exit="exit"
												transition={MORPH_TRANSITION}
												className="inline-block origin-left"
											>
												{showUpdateState ? (
													<span className="tabular-nums">
														{updateStateLabel}
													</span>
												) : announcing ? (
													<ColorRevealText
														band="6em"
														duration={1100}
														delay={85}
														className="font-medium"
													>
														{t("updater:announcement", {
															version: updateVersion,
														})}
													</ColorRevealText>
												) : (
													t(
														mdnsEnabled
															? "discovery:discoverable"
															: "discovery:contacts_only",
													)
												)}
											</motion.span>
										</AnimatePresence>
									</p>
								</div>
							</div>
							<div className="hidden shrink-0 items-center opacity-0 transition-opacity [transition-timing-function:var(--ease-out-cubic)] group-hover:flex group-hover:opacity-100 group-data-[state=open]:flex group-data-[state=open]:opacity-100">
								<div className="flex h-8 w-8 items-center justify-center rounded-2xl p-0 dark:group-data-[state=open]:bg-foreground/10 dark:hover:bg-foreground/10">
									<HeroIcon
										name="ellipsis-vertical"
										className="h-4 w-4"
										iconStyle="solid"
									/>
								</div>
							</div>
						</div>
					</div>
				</DropdownMenuTrigger>
				<DropdownMenuContent className="pill-surface glass-pill ml-2 w-[208px] border-none windows:dark:bg-neutral-800">
					<DropdownMenuLabel className="text-xs">
						{t("common:device")}
					</DropdownMenuLabel>
					<DropdownMenuItem
						className="text-xs hover:bg-black/10! dark:hover:bg-foreground/10!"
						onClick={navToSettings}
					>
						<HeroIcon
							name="cog-6-tooth"
							className="h-4 w-4 text-foreground"
							iconStyle="micro"
						/>{" "}
						{t("settings")}
					</DropdownMenuItem>
					<DropdownMenuItem
						className="text-xs hover:bg-black/10! dark:hover:bg-foreground/10!"
						onClick={copyEndpointTicket}
					>
						<HeroIcon
							name="ticket"
							className="h-4 w-4 text-foreground"
							iconStyle="micro"
						/>
						{t("peers:action_copy_endpoint_ticket")}
					</DropdownMenuItem>
					{updatePending && (
						<>
							<DropdownMenuSeparator className="dark:bg-white/10" />
							<DropdownMenuLabel className="text-xs">
								{t("updater:update_available")}
							</DropdownMenuLabel>
							<DropdownMenuItem
								className="text-xs hover:bg-black/10! dark:hover:bg-foreground/10!"
								disabled={updateBusy}
								onSelect={() => downloadAndInstall()}
							>
								<HeroIcon
									name="arrow-down-tray"
									className="h-4 w-4 text-foreground"
									iconStyle="micro"
								/>
								{updateBusy
									? updateStateLabel
									: t("updater:action_update_now", {
											version: updateVersion,
										})}
							</DropdownMenuItem>
						</>
					)}
					<DropdownMenuSeparator className="dark:bg-white/10" />
					<DropdownMenuLabel className="text-xs">Discovery</DropdownMenuLabel>
					<DropdownMenuItem
						className="text-xs hover:bg-black/10! dark:hover:bg-foreground/10!"
						onSelect={(e) => {
							e.preventDefault();
							toggleMdns();
						}}
					>
						<HeroIcon
							name={mdnsEnabled ? "signal-slash" : "signal"}
							className="h-4 w-4 text-foreground"
						/>
						{t(
							mdnsEnabled
								? "discovery:action_disable_mdns"
								: "discovery:action_enable_mdns",
						)}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</TooltipProvider>
	);
};
