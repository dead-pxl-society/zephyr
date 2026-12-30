import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Drawer } from "vaul";
import { DicebearAvatar } from "@/components/dicebear-avatar";
import { HeroIcon } from "@/components/hero-icon";
import { LucideIcon } from "@/components/lucide-icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/errors";
import { peerDisplayName } from "@/lib/utils/peer";
import type { Peer } from "@/type";
import { AvatarGlow } from "../avatar-glow";

type ContactSectionProps = {
	ticket: string | null;
	endpointId: string | null;
	onDone?: () => void;
};

type AddContactState = "loading" | "success" | "error";

const copy: Record<AddContactState, { title: string; description: string }> = {
	loading: {
		title: "share:receiving_contact_title",
		description: "share:receiving_contact_description",
	},
	success: {
		title: "share:received_contact_title",
		description: "share:received_contact_description",
	},
	error: {
		title: "share:receiving_contact_error_title",
		description: "share:receiving_contact_error_description",
	},
};

export const ContactSection = ({
	ticket,
	endpointId,
	onDone,
}: ContactSectionProps) => {
	const { t } = useTranslation(["common", "share"]);
	const [state, setState] = useState<AddContactState>("loading");
	const [contact, setContact] = useState<Peer | null>(null);
	const [failureReason, setFailureReason] = useState<string | null>(null);
	const ranRef = useRef(false);
	const seed = endpointId || "sumcontactendpointid";

	const renderIndicator = () => {
		if (state === "loading") return <Spinner />;
		if (state === "error")
			return <HeroIcon name="close" className="h-4 w-4" iconStyle="micro" />;

		return <LucideIcon name="user-round-check" className="left-px h-4 w-4" />;
	};

	useEffect(() => {
		if (ranRef.current || !ticket) return;
		ranRef.current = true;

		invoke<Peer>("add_contact_by_ticket_cmd", { ticket })
			.then((peer) => {
				setContact(peer);
				setState("success");
			})
			.catch((e) => {
				console.error("[receive] add contact failed", e);
				setFailureReason(errorMessage(e, "errors:generic_add_contact"));
				setState("error");
			});
	}, [ticket]);

	return (
		<div className="mt-4 space-y-6">
			<AnimatePresence initial={false} mode="popLayout">
				<motion.div
					key={`content-${state}`}
					className="space-y-1 pr-10"
					initial={{ opacity: 0, filter: "blur(4px)" }}
					animate={{ opacity: 1, filter: "blur(0px)" }}
					exit={{ opacity: 0, filter: "blur(4px)" }}
				>
					<Drawer.Title className="mb-0 font-bold text-xl">
						{t(copy[state].title)}
					</Drawer.Title>
					<Drawer.Description className="text-muted text-sm">
						{state === "error" && failureReason
							? failureReason
							: t(copy[state].description, {
									contact:
										peerDisplayName(contact) || contact?.endpointId || "",
								})}
					</Drawer.Description>
				</motion.div>
			</AnimatePresence>
			<div className="flex justify-center">
				<div className="relative">
					<AvatarGlow seed={seed} />
					<DicebearAvatar seed={seed} className="h-16 w-16" />
					<div className="absolute -right-1 -bottom-1 flex h-6 w-6 items-center justify-center rounded-full bg-background-popup">
						<AnimatePresence initial={false} mode="popLayout">
							<motion.div
								key={`indicator-${state}`}
								initial={{
									opacity: 0,
									transform: "scale(0.5)",
									filter: "blur(2px)",
								}}
								animate={{
									opacity: 1,
									transform: "scale(1)",
									filter: "blur(0px)",
								}}
								exit={{
									opacity: 0,
									transform: "scale(0.5)",
									filter: "blur(2px)",
								}}
								transition={{ duration: 0.1 }}
							>
								{renderIndicator()}
							</motion.div>
						</AnimatePresence>
					</div>
				</div>
			</div>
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
