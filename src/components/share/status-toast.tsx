import { toast } from "sonner";
import { HeroIcon } from "../hero-icon";

export const showStatusToast = (message: string) =>
	toast.custom(
		() => (
			<div className="flex w-full justify-center">
				<div className="edge-highlight flex items-center gap-x-2 rounded-full bg-background-popup/90 py-2 pr-4 pl-3 text-sm shadow-lg backdrop-blur-lg">
					<HeroIcon
						name="check-circle"
						iconStyle="solid"
						className="h-5 w-5 text-green-500 dark:text-green-400"
					/>
					{message}
				</div>
			</div>
		),
		{ duration: 2000, unstyled: true },
	);
