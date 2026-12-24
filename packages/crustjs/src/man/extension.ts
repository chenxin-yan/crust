import {
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/utils/installed-command-name";

import { defineExtension } from "../api/extension.ts";
import type { BuildFile, ExtensionFactory } from "../api/extension.ts";
import { buildCommandDocumentation, walkCommandDocumentation } from "../command/documentation.ts";
import type { NoKeys } from "../types.ts";
import { MAN } from "./id.ts";
import { manPageName, renderCommandPage } from "./mdoc.ts";

export interface ManOptions {
	/** Manual section. Defaults to 1. */
	readonly section?: number | undefined;
}

/** Adds build-time mdoc generation: one page per visible command, as `git-commit(1)`. */
export const man: ExtensionFactory<
	[options?: ManOptions],
	NoKeys,
	[],
	NoKeys,
	[],
	never,
	NoKeys,
	NoKeys,
	typeof MAN,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(MAN, { scope: "root" }).factory((extension, options = {}) => {
		// `crust build` runs build hooks from source; the `typeof` test lets a Crust-built
		// bundle fold this and drop the page renderer. A conditional, not an early return, which a
		// bundler does not follow.
		return typeof __CRUST_BUILT__ !== "undefined"
			? extension
			: extension.build(async ({ snapshot }) => {
					const section = options.section ?? 1;
					const pages: Array<BuildFile> = [];
					for (const { command, parent } of walkCommandDocumentation(
						buildCommandDocumentation(snapshot),
					)) {
						const name = manPageName(command);
						const where = parent ? ` (command "${command.path.slice(1).join(" ")}")` : "";
						// The page is installed as `man <name>`, and the name is a filename segment.
						if (!isInstalledCommandName(name)) {
							throw new Error(
								`Manual name "${name}"${where} is not a valid command name: use ${INSTALLED_COMMAND_NAME_RULE}.`,
							);
						}
						pages.push({
							path: `man/${name}.${section}`,
							content: renderCommandPage(command, parent, section),
						});
					}
					return pages;
				});
	}))();
