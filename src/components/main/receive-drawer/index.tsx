import { invoke } from "@tauri-apps/api/core";
import { useSetAtom } from "jotai";
import {
	type ForwardedRef,
	forwardRef,
	useImperativeHandle,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { receiveDrawerAtom } from "@/lib/store/jotai";
import { DynamicDrawer, type DynamicDrawerHandles } from "../dynamic-drawer";
import { ContactSection } from "./contact";
import { InputForm, type InputFormState } from "./input-form";
import { TransferSection } from "./transfer";

export interface ReceiveDrawerHandle {
	present: () => void;
	dismiss: () => void;
}

export interface ReceiveDrawerProps {
	input?: string;
	onClose?: () => void;
}

type ReceiveState = "input" | "contact" | "transfer";

export const ReceiveDrawer = forwardRef(
	(
		{ input: initialInput, onClose }: ReceiveDrawerProps,
		ref: ForwardedRef<ReceiveDrawerHandle>,
	) => {
		const [open, setOpen] = useState(false);
		const [receiveState, setReceiveState] = useState<ReceiveState>("input");
		const [receiveFormState, setReceiveFormState] =
			useState<InputFormState>("idle");
		const [currentTicket, setCurrentTicket] = useState<string | null>(null);
		const [currentEndpointId, setCurrentEndpointId] = useState<string | null>(
			null,
		);

		const drawerRef = useRef<DynamicDrawerHandles>(null);
		// Bumped on every close; async work from an older session drops its result.
		const sessionRef = useRef(0);
		const setReceiveDrawerData = useSetAtom(receiveDrawerAtom);

		const { t } = useTranslation();

		const close = () => {
			sessionRef.current += 1;
			setOpen(false);
			onClose?.();
		};

		const present = () => {
			setOpen(true);
			drawerRef.current?.present();
		};
		const dismiss = () => {
			drawerRef.current?.dismiss();
			close();
		};

		const handleOpenChange = (newOpen: boolean) => {
			if (!newOpen) close();
		};

		const clearState = () => {
			setReceiveState("input");
			setReceiveFormState("idle");
			setReceiveDrawerData({ visible: false, data: undefined });
			setCurrentTicket(null);
			setCurrentEndpointId(null);
		};

		const handleReceiveBlob = async (ticket: string) => {
			const session = sessionRef.current;
			setReceiveFormState("processing");
			try {
				await invoke("download", { ticket });
				if (session !== sessionRef.current) return;
				setReceiveState("transfer");
				setReceiveFormState("idle");
			} catch (_e) {
				if (session !== sessionRef.current) return;
				setReceiveFormState("error");
				setTimeout(() => {
					if (session === sessionRef.current) setReceiveFormState("idle");
				}, 2000);
				setCurrentTicket(null);
			}
		};

		const handleReceiveContact = async (ticket: string) => {
			const session = sessionRef.current;
			try {
				const endpointId = await invoke<string>("endpoint_id_from_ticket", {
					ticket,
				});
				if (session !== sessionRef.current) return;
				setCurrentEndpointId(endpointId);
				setReceiveState("contact");
			} catch (e) {
				console.log(JSON.stringify(e));
				toast.error(t("errors:invalid_ticket"));
			}
		};

		const handleTicketSubmit = (ticket: string) => {
			setCurrentTicket(ticket);

			if (ticket.startsWith("blob")) {
				handleReceiveBlob(ticket);
				return;
			}

			handleReceiveContact(ticket);
		};

		const renderContent = () => {
			switch (receiveState) {
				case "input":
					return (
						<InputForm
							initialInput={initialInput}
							state={receiveFormState}
							open={open}
							onSubmit={handleTicketSubmit}
						/>
					);
				case "contact":
					return (
						<ContactSection
							ticket={currentTicket}
							endpointId={currentEndpointId}
							onDone={dismiss}
						/>
					);
				case "transfer":
					return <TransferSection ticket={currentTicket} onDone={dismiss} />;
			}
		};

		useImperativeHandle(ref, () => ({ present, dismiss }));

		return (
			<DynamicDrawer
				ref={drawerRef}
				viewKey={receiveState}
				onOpenChange={handleOpenChange}
				onClosed={clearState}
			>
				{renderContent()}
			</DynamicDrawer>
		);
	},
);
