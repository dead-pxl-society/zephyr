import {
	type PropsWithChildren,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { cn } from "@/lib/utils";

const PEEK_FRACTION = 0.4;

interface PeekScrollProps {
	/** Rows shown before the list scrolls. Without it, children render as is. */
	rows?: number;
	itemSelector: string;
	className?: string;
}

export const PeekScroll = ({
	rows,
	itemSelector,
	className,
	children,
}: PropsWithChildren<PeekScrollProps>) => {
	const viewportRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const [maxHeight, setMaxHeight] = useState<number>();

	useLayoutEffect(() => {
		const viewport = viewportRef.current;
		const content = contentRef.current;
		if (rows == null || !viewport || !content) return;

		// offsetTop ignores transforms, so the result stays correct while a
		// parent animates its scale.
		const measure = () => {
			const peek = viewport.querySelectorAll<HTMLElement>(itemSelector)[rows];
			if (!peek) {
				setMaxHeight(undefined);
				return;
			}

			let top = 0;
			let node: HTMLElement | null = peek;
			while (node && node !== viewport) {
				top += node.offsetTop;
				node = node.offsetParent as HTMLElement | null;
			}

			setMaxHeight(Math.round(top + peek.offsetHeight * PEEK_FRACTION));
		};

		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(content);
		return () => observer.disconnect();
	}, [rows, itemSelector]);

	if (rows == null) return <>{children}</>;

	return (
		<div
			ref={viewportRef}
			className={cn("relative overflow-y-auto", className)}
			style={{ maxHeight }}
		>
			<div ref={contentRef}>{children}</div>
		</div>
	);
};
