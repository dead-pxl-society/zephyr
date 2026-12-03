import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { HeroIcon } from "@/components/hero-icon";
import { Spinner } from "@/components/ui/spinner";

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			theme={theme as ToasterProps["theme"]}
			className="toaster group"
			icons={{
				success: (
					<HeroIcon
						name="check-circle"
						iconStyle="mini"
						className="size-4 text-green-500 dark:text-green-400"
					/>
				),
				info: (
					<HeroIcon
						name="information-circle"
						iconStyle="mini"
						className="size-4 text-accent"
					/>
				),
				warning: (
					<HeroIcon
						name="exclamation-triangle"
						iconStyle="mini"
						className="size-4 text-amber-500 dark:text-amber-400"
					/>
				),
				error: (
					<HeroIcon
						name="x-circle"
						iconStyle="mini"
						className="size-4 text-destructive"
					/>
				),
				loading: <Spinner className="size-4" />,
			}}
			style={
				{
					"--normal-bg": "var(--popover)",
					"--normal-text": "var(--popover-foreground)",
					"--normal-border": "var(--border)",
					"--border-radius": "var(--radius)",
				} as React.CSSProperties
			}
			{...props}
		/>
	);
};

export { Toaster };
