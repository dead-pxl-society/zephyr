import type { Peer } from "@/type";

export const peerDisplayName = (
	peer?: Pick<Peer, "alias" | "name"> | null,
): string | undefined => peer?.alias || peer?.name;
