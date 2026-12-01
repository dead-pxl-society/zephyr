/** Dev-only. Changes the page, not the database. `transfersMock.help()` lists the controls. */

import type { PathKind } from "@/type";
import {
	type StoredTransfer,
	transferKey,
	useTransferStore,
} from "./transfers";

const STORAGE_KEY = "zephyr.transfersMock";

/** "bluetooth" stands in for a kind that this app version does not know. */
const CYCLE: (string[] | undefined)[] = [
	["direct"],
	["relay"],
	["relay", "direct"],
	["direct", "relay"],
	["custom"],
	["custom", "relay"],
	["bluetooth"],
	undefined,
];

type MockState = { mode: "cycle" } | { mode: "fixed"; kinds: string[] };

const readState = (): MockState | null => {
	const raw = localStorage.getItem(STORAGE_KEY);
	if (!raw) return null;
	try {
		return JSON.parse(raw) as MockState;
	} catch {
		return null;
	}
};

export const applyTransfersMock = (
	transfers: StoredTransfer[],
): StoredTransfer[] => {
	const state = readState();
	if (!state) return transfers;

	return transfers.map((transfer, i) => ({
		...transfer,
		networkPaths: (state.mode === "cycle"
			? CYCLE[i % CYCLE.length]
			: state.kinds) as StoredTransfer["networkPaths"],
	}));
};

let reload: () => void = () => {};

const save = (state: MockState | null) => {
	if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	else localStorage.removeItem(STORAGE_KEY);
	reload();
};

type LiveCard = {
	kind: "inbound" | "outbound";
	route: string[];
};

/** Relay first, then direct: the usual order when hole punching works. */
const LIVE_CARDS: LiveCard[] = [
	{ kind: "inbound", route: ["relay", "direct"] },
	{ kind: "inbound", route: ["custom"] },
	{ kind: "outbound", route: ["direct"] },
	{ kind: "outbound", route: ["relay"] },
];

const LIVE_SIZE = 50_000_000;
const LIVE_TICK_MS = 200;
const LIVE_DURATION_MS = 10_000;

let liveTimer: ReturnType<typeof setInterval> | undefined;

/** Negative ids, so they never collide with real transfers. */
const liveInboundId = (i: number) => -(i + 1);
const liveOutboundKey = (i: number) =>
	transferKey(-(i + 1), `mock-endpoint-${i}`);

const stopLive = () => {
	clearInterval(liveTimer);
	liveTimer = undefined;
	const store = useTransferStore.getState();
	LIVE_CARDS.forEach((card, i) => {
		if (card.kind === "inbound") store.deleteInbound(liveInboundId(i));
		else store.deleteOutbound(liveOutboundKey(i));
	});
};

const startLive = (fixed?: string) => {
	stopLive();
	const store = useTransferStore.getState();
	const routeOf = (card: LiveCard) => (fixed ? [fixed] : card.route);
	const pathAt = (card: LiveCard, progress: number) => {
		const route = routeOf(card);
		const step = Math.min(
			Math.floor(progress * route.length),
			route.length - 1,
		);
		return route[step] as PathKind;
	};

	LIVE_CARDS.forEach((card, i) => {
		const networkPath = pathAt(card, 0);
		if (card.kind === "inbound") {
			store.startInbound(liveInboundId(i), {
				id: liveInboundId(i),
				status: "receiving",
				size: LIVE_SIZE,
				files: i + 1,
				from: { endpointId: `mock-endpoint-${i}`, name: `Mock peer ${i + 1}` },
				networkPath,
			});
		} else {
			store.upsertOutbound({
				requestId: -(i + 1),
				parcelId: -(i + 1),
				endpointId: `mock-endpoint-${i}`,
				status: "transfering",
				size: LIVE_SIZE,
				files: i + 1,
				to: { endpointId: `mock-endpoint-${i}`, name: `Mock peer ${i + 1}` },
				networkPath,
			});
		}
	});

	const startedAt = Date.now();
	liveTimer = setInterval(() => {
		const progress =
			((Date.now() - startedAt) % LIVE_DURATION_MS) / LIVE_DURATION_MS;
		const store = useTransferStore.getState();
		const progressMap = { ...store.progressMap };

		LIVE_CARDS.forEach((card, i) => {
			const networkPath = pathAt(card, progress);
			if (card.kind === "inbound") {
				const id = liveInboundId(i);
				if (store.inbound[id]?.networkPath !== networkPath) {
					store.updateInbound(id, { networkPath });
				}
				progressMap[id] = progress;
			} else {
				const key = liveOutboundKey(i);
				if (store.outbound[key]?.networkPath !== networkPath) {
					store.updateOutbound(key, { networkPath });
				}
				progressMap[key] = progress;
			}
		});

		// The outbound tracker reads a drop in bytes as a new blob, so set progress directly.
		useTransferStore.setState({ progressMap });
	}, LIVE_TICK_MS);
};

const controls = {
	help() {
		console.info(
			[
				"transfersMock.on()             each row gets a different network path state",
				"transfersMock.paths(...kinds)  every row gets these kinds, e.g. paths('relay', 'direct')",
				"transfersMock.paths()          every row has no network paths (an old transfer)",
				"transfersMock.live()           add fake active transfers; some change path as they progress",
				"transfersMock.live(kind)       fake active transfers that all use this kind, e.g. live('bluetooth')",
				"transfersMock.off()            remove the fake active transfers and show the real stored values",
			].join("\n"),
		);
	},
	on() {
		save({ mode: "cycle" });
	},
	paths(...kinds: string[]) {
		save({ mode: "fixed", kinds });
	},
	live(kind?: string) {
		startLive(kind);
	},
	off() {
		stopLive();
		save(null);
	},
};

export const installTransfersMock = (onChange: () => void) => {
	reload = onChange;
	(window as unknown as { transfersMock: typeof controls }).transfersMock =
		controls;
};
