import { atom } from "jotai";
import type { ReceiveDrawerProps } from "@/components/main/receive-drawer";
import type { ShareDrawerProps } from "@/type";

interface ShareDrawerAtom {
	visible: boolean;
	data?: ShareDrawerProps;
}

interface ReceiveDrawerAtom {
	visible: boolean;
	data?: ReceiveDrawerProps;
}

export const shareDrawerAtom = atom<ShareDrawerAtom>({ visible: false });

export const receiveDrawerAtom = atom<ReceiveDrawerAtom>({ visible: false });

export const addContactDrawerAtom = atom<{ visible: boolean }>({
	visible: false,
});
