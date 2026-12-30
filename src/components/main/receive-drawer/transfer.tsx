import { motion, useSpring } from "motion/react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Drawer } from "vaul";
import { HeroIcon } from "@/components/hero-icon";
import { ProgressBar } from "@/components/progress-bar";
import { Button } from "@/components/ui/button";
import {
	useInboundTransferByTicket,
	useInboundTransferProgressByTicket,
} from "@/lib/store/transfers";

type InboundStatus = NonNullable<
	ReturnType<typeof useInboundTransferByTicket>
>["status"];

const copy = {
	progress: {
		title: "share:receiving_transfer_title",
		description: "share:receiving_transfer_description",
	},
	done: {
		title: "notifications:transfer_complete_title",
		description: "notifications:transfer_complete_body",
	},
	fail: {
		title: "share:receiving_transfer_error_title",
		description: "share:receiving_transfer_error_description",
	},
};

const DONE_CLOSE_DELAY_MS = 950;
const FAIL_CLOSE_DELAY_MS = 1600;

type TransferSectionProps = {
	ticket: string | null;
	onDone?: () => void;
};

export const TransferSection = ({ ticket, onDone }: TransferSectionProps) => {
	const { t } = useTranslation(["common", "share", "peers", "notifications"]);

	const inbound = useInboundTransferByTicket(ticket);

	const transferProgress = useInboundTransferProgressByTicket(ticket);
	const progress = useSpring(0, { duration: 0.2, bounce: 0 });

	useEffect(() => {
		progress.set(transferProgress || 0);
	}, [transferProgress]);

	// The store deletes failed transfers, so keep the last status seen.
	const lastStatusRef = useRef<InboundStatus>("connecting");
	if (inbound?.status) lastStatusRef.current = inbound.status;
	const status = lastStatusRef.current;
	const inProgress =
		status === "connecting" || status === "receiving" || status === "exporting";
	const { title, description } =
		copy[status === "done" || status === "fail" ? status : "progress"];

	useEffect(() => {
		if (status !== "done" && status !== "fail") return;

		const timer = setTimeout(
			() => onDone?.(),
			status === "done" ? DONE_CLOSE_DELAY_MS : FAIL_CLOSE_DELAY_MS,
		);
		return () => clearTimeout(timer);
	}, [status]);

	return (
		<div className="mt-4 space-y-6">
			<div className="space-y-1 pr-10">
				<Drawer.Title className="mb-0 font-bold text-xl">
					{t(title)}
				</Drawer.Title>
				<Drawer.Description className="min-h-15 text-muted text-sm">
					{t(description)}
				</Drawer.Description>
			</div>
			<motion.div
				initial={{ opacity: 0, transform: "scale(0.75)", filter: "blur(4px)" }}
				animate={{ opacity: 1, transform: "scale(1)", filter: "blur(0)" }}
				exit={{ opacity: 0, transform: "scale(0.75)", filter: "blur(4px)" }}
				key={inProgress ? "recv-status-progress" : `recv-status-${status}`}
				className="flex h-6 w-full items-center justify-center"
			>
				{inProgress && <ProgressBar progress={progress} showPercentage />}
				{status === "done" && (
					<div className="flex flex-row items-center gap-x-2">
						<HeroIcon
							name="check-circle"
							className="h-5 w-5 text-green-500 dark:text-green-400"
							iconStyle="solid"
						/>
						<p>{t("peers:status_done")}</p>
					</div>
				)}
				{status === "fail" && (
					<div className="flex flex-row items-center gap-x-2">
						<HeroIcon
							name="x-circle"
							className="h-5 w-5 text-red-500 dark:text-red-400"
							iconStyle="solid"
						/>
						<p>{t("peers:status_failed")}</p>
					</div>
				)}
			</motion.div>
			<Button
				onClick={onDone}
				className="w-full rounded-full bg-background hover:bg-background/60 active:scale-[0.97]"
				variant="secondary"
			>
				{t("common:done")}
			</Button>
		</div>
	);
};
