import { listen } from "@tauri-apps/api/event";
import {
	bind,
	play,
	type SoundName,
	setEnabled,
	setTheme,
	setVolume,
} from "cuelume";
import { canNotify } from "../notify";
import { useUserStore } from "./user";

bind();
setTheme("default");
setVolume(1);

const applySoundSetting = (sounds?: boolean) => setEnabled(sounds ?? true);

applySoundSetting(useUserStore.getState().user?.sounds);
useUserStore.subscribe((state) => applySoundSetting(state.user?.sounds));

// Backend sounds come with a receive notification, and the OS already plays a sound for it.
listen<SoundName>("sound:play", async (event) => {
	if (await canNotify()) return;
	play(event.payload);
});
