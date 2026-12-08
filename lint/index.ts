import { definePlugin } from "vite-plus/lint/plugins";

import { droppableBuildMarker } from "./rules/droppable-build-marker.ts";
import { noProcessIsTty } from "./rules/no-process-is-tty.ts";

/**
 * This repository's own lint rules, one file each in `rules/` beside its test. The root
 * `vite.config.ts` loads the plugin and is the only place that turns a rule on for a set of files.
 */
export default definePlugin({
	meta: { name: "crust" },
	rules: {
		"droppable-build-marker": droppableBuildMarker,
		"no-process-is-tty": noProcessIsTty,
	},
});
