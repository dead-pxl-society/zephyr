/** Dev-only. Changes the page, not the database. `transfersMock.help()` lists the controls. */

import type { StoredTransfer } from "./transfers";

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

const controls = {
	help() {
		console.info(
			[
				"transfersMock.on()             each row gets a different network path state",
				"transfersMock.paths(...kinds)  every row gets these kinds, e.g. paths('relay', 'direct')",
				"transfersMock.paths()          every row has no network paths (an old transfer)",
				"transfersMock.off()            show the real stored values",
			].join("\n"),
		);
	},
	on() {
		save({ mode: "cycle" });
	},
	paths(...kinds: string[]) {
		save({ mode: "fixed", kinds });
	},
	off() {
		save(null);
	},
};

export const installTransfersMock = (onChange: () => void) => {
	reload = onChange;
	(window as unknown as { transfersMock: typeof controls }).transfersMock =
		controls;
};
