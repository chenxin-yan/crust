import { completion } from "@crustjs/completion";
import { Crust } from "@crustjs/core";
import { didYouMean, help, json, renderHelp, updateNotifier, version } from "@crustjs/extensions";
import { man } from "@crustjs/man";
import { skills } from "@crustjs/skills";

// Named imports, so the build embeds these fields and not the whole package.json.
import { description, name, version as currentVersion } from "../package.json";

/** The completed root builder and Extensions for the `crust` CLI. */
export const crustBase = new Crust("crust", { description }).extend(
	version(currentVersion),
	updateNotifier({ currentVersion, packageName: name }),
	didYouMean({ help: renderHelp }),
	json(),
	completion({ version: currentVersion }),
	man(),
	skills({}),
	help(),
);
