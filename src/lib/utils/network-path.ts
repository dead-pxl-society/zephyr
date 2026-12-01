import type { TFunction } from "i18next";
import type { PathKind } from "@/type";

const KNOWN_KINDS: readonly string[] = [
	"direct",
	"relay",
	"custom",
] satisfies PathKind[];

/** Kinds from a newer app version show their raw name. */
export const pathKindLabel = (t: TFunction, kind: string): string =>
	KNOWN_KINDS.includes(kind)
		? t(`path_${kind}`, { ns: "transfers" })
		: kind.charAt(0).toUpperCase() + kind.slice(1);

export const networkPathsLabel = (
	t: TFunction,
	kinds: readonly string[] | undefined,
): string => {
	if (!kinds || kinds.length === 0) return "—";
	if (kinds.length === 1) return pathKindLabel(t, kinds[0]);

	return t("path_mixed", { ns: "transfers" });
};

const styleKind = (kind: string): PathKind =>
	KNOWN_KINDS.includes(kind) ? (kind as PathKind) : "custom";

/** Unknown kinds use the custom hint. */
export const networkPathsHint = (
	t: TFunction,
	kinds: readonly string[] | undefined,
): string | null => {
	if (!kinds || kinds.length === 0) return null;
	if (kinds.length === 1) {
		return t(`path_${styleKind(kinds[0])}_hint`, { ns: "transfers" });
	}

	const paths = kinds.map((kind) => pathKindLabel(t, kind)).join(" → ");
	return t("path_mixed_hint", { ns: "transfers", paths });
};

export type NetworkPathVariant = PathKind | "mixed" | "none";

/** Kinds from a newer app version use the `custom` style. */
export const networkPathVariant = (
	kinds: readonly string[] | undefined,
): NetworkPathVariant => {
	if (!kinds || kinds.length === 0) return "none";
	if (kinds.length > 1) return "mixed";
	return styleKind(kinds[0]);
};

/** The most kinds that a mixed badge splits into before it uses the plain mixed color. */
export const MAX_SPLIT_KINDS = 4;

const SPLIT_ANGLE = "110deg";

/** Hard color stops, one equal slice for each kind, in order of first use. */
export const splitGradient = (
	kinds: readonly string[],
	layer: "bg" | "fg",
): string => {
	const step = 100 / kinds.length;
	const stops = kinds.map(
		(kind, i) =>
			`var(--path-${styleKind(kind)}-${layer}) ${i * step}% ${(i + 1) * step}%`,
	);
	return `linear-gradient(${SPLIT_ANGLE}, ${stops.join(", ")})`;
};
