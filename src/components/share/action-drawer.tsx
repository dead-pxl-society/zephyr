import { type ForwardedRef, forwardRef, useRef } from "react";
import { Drawer } from "vaul";
import { cn } from "@/lib/utils";
import {
	DynamicDrawer,
	type DynamicDrawerHandles,
} from "../main/dynamic-drawer";
import { Button } from "../ui/button";

type ActionDrawerProps = {
	viewKey: string;
	title: string;
	description: string;
	secondaryLabel: string;
	primaryLabel: string;
	destructive?: boolean;
	focus?: "primary" | "secondary";
	onSecondary: () => void;
	onPrimary: () => void;
	onClosed?: () => void;
};

export const ActionDrawer = forwardRef(
	(
		{
			viewKey,
			title,
			description,
			secondaryLabel,
			primaryLabel,
			destructive,
			focus = "primary",
			onSecondary,
			onPrimary,
			onClosed,
		}: ActionDrawerProps,
		ref: ForwardedRef<DynamicDrawerHandles>,
	) => {
		const primaryRef = useRef<HTMLButtonElement>(null);
		const secondaryRef = useRef<HTMLButtonElement>(null);

		const handleOpenAutoFocus = (event: Event) => {
			event.preventDefault();
			(focus === "primary" ? primaryRef : secondaryRef).current?.focus();
		};

		return (
			<DynamicDrawer
				ref={ref}
				viewKey={viewKey}
				edgeToEdge
				overlayClassName="bg-black/40"
				onClosed={onClosed}
				onOpenAutoFocus={handleOpenAutoFocus}
			>
				<div className="mt-4 space-y-6">
					<div className="space-y-1 pr-10">
						<Drawer.Title className="mb-0 font-bold text-xl">
							{title}
						</Drawer.Title>
						<Drawer.Description className="text-muted text-sm">
							{description}
						</Drawer.Description>
					</div>
					<div className="flex gap-x-2">
						<Button
							ref={secondaryRef}
							onClick={onSecondary}
							className="flex-1 rounded-full bg-background hover:bg-background/60 active:scale-[0.97]"
							variant="secondary"
							size="lg"
						>
							{secondaryLabel}
						</Button>
						<Button
							ref={primaryRef}
							onClick={onPrimary}
							className={cn(
								"flex-1 rounded-full active:scale-[0.97]",
								destructive && "bg-red-500 text-white hover:bg-red-600",
							)}
							variant={destructive ? "default" : "zephyr"}
							size="lg"
						>
							{primaryLabel}
						</Button>
					</div>
				</div>
			</DynamicDrawer>
		);
	},
);
