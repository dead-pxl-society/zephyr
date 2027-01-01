import useAvatar from "@/lib/hooks/use-avatar";

export const AvatarGlow = ({ seed }: { seed: string }) => {
	const { uri } = useAvatar(seed);

	return (
		<img
			src={uri || ""}
			alt=""
			aria-hidden
			className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-250 opacity-10 blur-lg saturate-150"
		/>
	);
};
