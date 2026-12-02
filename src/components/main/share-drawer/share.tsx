import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Drawer } from "vaul";
import { HeroIcon } from "@/components/hero-icon";
import {
	type ContentStatus,
	ShareContent,
} from "@/components/share/share-content";
import { Button } from "@/components/ui/button";
import { hydrateFamilyStore } from "@/lib/store/family";
import type { Parcel } from "@/lib/store/parcels";
import { hydratePeerStore } from "@/lib/store/peers";
import type { PeerInfo } from "@/type";

type ShareSectionProps = {
	parcel: Parcel | null;
	contentStatus: ContentStatus;
	onContentStatusChange: (status: ContentStatus) => void;
	onPush?: (parcel: Parcel, peer: PeerInfo) => void;
	onCancel?: (endpointId: string) => void;
	onNavBack?: () => void;
};

export const ShareSection = ({
	parcel,
	contentStatus,
	onContentStatusChange,
	onPush,
	onCancel,
	onNavBack,
}: ShareSectionProps) => {
	const { t } = useTranslation(["common", "share"]);

	const handlePush = (peer: PeerInfo) => {
		if (parcel === null || !onPush) return;
		onPush(parcel, peer);
	};

	useEffect(() => {
		hydratePeerStore().catch((e) => console.error("[share] peers", e));
		hydrateFamilyStore().catch((e) => console.error("[share] family", e));
	}, []);

	return (
		<div className="pt-4">
			<div className="flex items-center gap-x-2 px-1">
				<Button
					variant="ghost"
					onClick={onNavBack}
					className="h-8 w-8 shrink-0 rounded-full p-0! hover:bg-secondary"
				>
					<HeroIcon name="chevron-left" className="-ml-0.5" />
				</Button>
				<div>
					<Drawer.Title className="line-clamp-1 font-bold text-xl">
						{t("share_title", { ns: "share" })}
					</Drawer.Title>
					<Drawer.Description className="line-clamp-2 text-muted text-sm">
						{t("share_description", {
							count: parcel?.totalFiles || 1,
							ns: "share",
						})}
					</Drawer.Description>
				</div>
			</div>
			<ShareContent
				parcel={parcel}
				contentStatus={contentStatus}
				onContentStatusChange={onContentStatusChange}
				onPush={handlePush}
				onCancel={onCancel}
				className="h-96"
				host="dialog"
				animateOnMount={false}
			/>
		</div>
	);
};
