import { type ComponentProps, type CSSProperties, useState } from "react";
import { cn } from "@/lib/utils";

type CssLength = `${number}em` | `${number}px` | `${number}rem`;

type ColorRevealTextProps = ComponentProps<"span"> & {
	duration?: number;
	delay?: number;
	band?: CssLength;
	blur?: CssLength;
};

function ColorRevealText({
	duration,
	delay,
	band,
	blur,
	className,
	style,
	children,
	onAnimationEnd,
	...props
}: ColorRevealTextProps) {
	const [done, setDone] = useState(false);

	return (
		<span
			data-slot="color-reveal-text"
			className={cn("color-reveal", className)}
			style={
				{
					...(duration !== undefined && {
						"--color-reveal-duration": `${duration}ms`,
					}),
					...(delay !== undefined && { "--color-reveal-delay": `${delay}ms` }),
					...(band !== undefined && { "--color-reveal-band": band }),
					...(blur !== undefined && { "--color-reveal-blur": blur }),
					...style,
				} as CSSProperties
			}
			onAnimationEnd={(event) => {
				if (event.target !== event.currentTarget.firstElementChild) return;
				// Plain text after the sweep keeps selection and font smoothing native.
				setDone(true);
				onAnimationEnd?.(event);
			}}
			{...props}
		>
			{done ? (
				children
			) : (
				<>
					<span className="color-reveal-crisp">{children}</span>
					<span aria-hidden className="color-reveal-glow">
						{children}
					</span>
				</>
			)}
		</span>
	);
}

export { ColorRevealText };
