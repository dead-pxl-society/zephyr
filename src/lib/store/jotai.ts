import { atom } from "jotai";
import type { ReceiveDialogProps } from "@/components/main/receive-dialog";
import type { ShareDrawerProps } from "@/type";

interface ShareDrawerAtom {
	visible: boolean;
	data?: ShareDrawerProps;
}

interface ReceiveDialogAtom {
	visible: boolean;
	data?: ReceiveDialogProps;
}

export const shareDrawerAtom = atom<ShareDrawerAtom>({ visible: false });

export const receiveDialogAtom = atom<ReceiveDialogAtom>({ visible: false });

export const addContactDrawerAtom = atom<{ visible: boolean }>({
	visible: false,
});
