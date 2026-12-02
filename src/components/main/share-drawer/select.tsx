import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import dayjs from "dayjs";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Drawer } from "vaul";
import { HeroIcon } from "@/components/hero-icon";
import { PeekScroll } from "@/components/peek-scroll";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { type Parcel, useRecentParcels } from "@/lib/store/parcels";
import { humanReadableSize } from "@/lib/utils";

export type SelectSectionProps = {
	connecting?: boolean;
	maxVisibleRows?: number;
	onSelectParcel?: (parcel: Parcel) => void;
	onImport?: (importingParcelId: number, totalFiles: number) => void;
};

type ParcelItemProps = {
	parcel: Parcel;
	connecting?: boolean;
	selected?: boolean;
	onSelect?: (parcel: Parcel) => void;
};

export const SelectSection = ({
	connecting = false,
	maxVisibleRows,
	onImport,
	onSelectParcel,
}: SelectSectionProps) => {
	const [selectedParcel, setSelectedParcel] = useState<number | null>(null);
	const { t } = useTranslation(["common", "share", "parcels"]);

	const recentParcels = useRecentParcels(20);

	const selectFiles = async () => {
		try {
			const files = await open({ multiple: true });
			if (!files?.length) return;

			const parcel = await invoke<Parcel>("import", { files });
			if (onImport) onImport(parcel.id, parcel.totalFiles || files.length);
		} catch (e) {
			console.log(JSON.stringify(e));
		}
	};

	const handleSelectParcel = (parcel: Parcel) => {
		if (connecting) return;
		onSelectParcel?.(parcel);

		setSelectedParcel(parcel.id);
	};

	return (
		<div className="pt-4">
			<div className="flex items-center gap-x-4 px-4">
				<div className="flex-1">
					<Drawer.Title className="line-clamp-1 font-bold text-xl">
						{t("share_dialog_title", { ns: "share" })}
					</Drawer.Title>
					<Drawer.Description className="line-clamp-2 text-muted text-sm">
						{t("share_dialog_description", { ns: "share" })}
					</Drawer.Description>
				</div>
				<Button
					className="shrink-0 rounded-full active:scale-[0.96]"
					variant="secondary"
					onClick={selectFiles}
				>
					<HeroIcon name="folder" iconStyle="micro" />{" "}
					{t("action_select_files")}
				</Button>
			</div>
			{recentParcels.length > 0 ? (
				<PeekScroll
					rows={maxVisibleRows}
					itemSelector="ol > li"
					className="mt-4"
				>
					<ol className="px-2">
						{recentParcels.map((parcel) => (
							<ParcelItem
								key={`nsd-parcel-${parcel.id}`}
								parcel={parcel}
								connecting={connecting}
								selected={selectedParcel === parcel.id}
								onSelect={handleSelectParcel}
							/>
						))}
					</ol>
				</PeekScroll>
			) : (
				<div className="mt-6 mb-2 px-4 text-center">
					<p className="text-lg">{t("empty_select_title", { ns: "share" })}</p>
					<p className="text-muted text-sm">
						{t("empty_select_description", {
							ns: "share",
							action: t("action_select_files"),
						})}
					</p>
				</div>
			)}
		</div>
	);
};

const ParcelItem = ({
	parcel,
	connecting,
	selected,
	onSelect,
}: ParcelItemProps) => {
	const { t } = useTranslation(["common", "parcels"]);

	const humanReadable = humanReadableSize(parcel.size || 0);
	const timeFromNow = dayjs(parcel.date).fromNow();

	const handleSelect = () => {
		if (onSelect) onSelect(parcel);
	};

	return (
		<li className="w-full">
			<Button
				variant="ghost"
				className="h-14 w-full items-center justify-between p-0 px-2 text-start hover:bg-secondary/60"
				disabled={connecting}
				onClick={handleSelect}
			>
				<div className="flex flex-1 flex-col items-start">
					<p>{t("parcel_name", { id: parcel.id, ns: "parcels" })}</p>
					<span className="text-muted text-sm">
						{t("files_count", { count: parcel.totalFiles })} · {humanReadable} ·{" "}
						{timeFromNow}
					</span>
				</div>
				{selected && connecting ? (
					<Spinner className="h-4 w-4" />
				) : (
					<HeroIcon
						name="chevron-right"
						iconStyle="mini"
						className="shrink-0 text-muted"
					/>
				)}
			</Button>
		</li>
	);
};
