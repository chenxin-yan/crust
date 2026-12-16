import { definePlugin } from "vite-plus/lint/plugins";

import { commandOptions } from "./rules/command-options.ts";
import { droppableBuildMarker } from "./rules/droppable-build-marker.ts";
import { noOtherExtensionId } from "./rules/no-other-extension-id.ts";
import { noOtherExtensionImport } from "./rules/no-other-extension-import.ts";
import { noProcessIsTty } from "./rules/no-process-is-tty.ts";

/**
 * This repository's own lint rules, one file each in `rules/` beside its test. The root
 * `vite.config.ts` loads the plugin and is the only place that turns a rule on for a set of files.
 */
export default definePlugin({
	meta: { name: "crust" },
	rules: {
		"command-options": commandOptions,
		"droppable-build-marker": droppableBuildMarker,
		"no-other-extension-id": noOtherExtensionId,
		"no-other-extension-import": noOtherExtensionImport,
		"no-process-is-tty": noProcessIsTty,
	},
});
