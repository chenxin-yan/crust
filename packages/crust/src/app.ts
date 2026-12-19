import { Crust } from "crustjs";
import { completion } from "crustjs/completion";
import { didYouMean, help, json, updateNotifier, version } from "crustjs/extensions";
import { man } from "crustjs/man";
import { skills } from "crustjs/skills";

import pkg from "../package.json" with { type: "json" };

const { description, name, version: currentVersion } = pkg;

/** The completed root builder and Extensions for the `crust` CLI. */
export const crustBase = new Crust("crust", { description }).extend(
	version(currentVersion),
	updateNotifier({ currentVersion, packageName: name }),
	didYouMean(),
	json(),
	completion({ version: currentVersion }),
	man(),
	skills(),
	help({ onUnknownCommand: true }),
);
