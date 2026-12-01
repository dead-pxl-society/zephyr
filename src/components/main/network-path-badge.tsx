import { useTranslation } from "react-i18next";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
	MAX_SPLIT_KINDS,
	type NetworkPathVariant,
	networkPathsHint,
	networkPathsLabel,
	networkPathVariant,
	splitGradient,
} from "@/lib/utils/network-path";

export const BADGE_CLASSES: Record<NetworkPathVariant, string> = {
	direct: "bg-(--path-direct-bg) text-(--path-direct-fg)",
	relay: "bg-(--path-relay-bg) text-(--path-relay-fg)",
	custom: "bg-(--path-custom-bg) text-(--path-custom-fg)",
	mixed: "bg-(--path-mixed-bg) text-(--path-mixed-fg)",
	none: "text-muted",
};

const BOX = "rounded-xl font-mono text-xs";
const PADDING = "px-3 py-1";

type NetworkPathBadgeProps = {
	kinds?: readonly string[];
	className?: string;
};

export const NetworkPathBadge = ({
	kinds,
	className,
}: NetworkPathBadgeProps) => {
	const { t } = useTranslation();
	const label = networkPathsLabel(t, kinds);
	const variant = networkPathVariant(kinds);
	const hint = networkPathsHint(t, kinds);

	const badge =
		variant !== "mixed" || !kinds || kinds.length > MAX_SPLIT_KINDS ? (
			<span
				className={cn(
					"inline-block",
					BOX,
					PADDING,
					BADGE_CLASSES[variant],
					className,
				)}
			>
				{label}
			</span>
		) : (
			// The text gradient must cover the same box as the background one, so
			// that its slice edges line up with the background's.
			<span
				className={cn("inline-block", BOX, className)}
				style={{ backgroundImage: splitGradient(kinds, "bg") }}
			>
				<span
					className={cn("block bg-clip-text text-transparent", PADDING)}
					style={{ backgroundImage: splitGradient(kinds, "fg") }}
				>
					{label}
				</span>
			</span>
		);

	if (!hint) return badge;

	return (
		<Tooltip>
			<TooltipTrigger asChild>{badge}</TooltipTrigger>
			<TooltipContent>
				<p>{hint}</p>
			</TooltipContent>
		</Tooltip>
	);
};
