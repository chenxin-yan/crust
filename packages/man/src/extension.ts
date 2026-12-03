import { defineExtension } from "@crustjs/core";
import type { BuildFile, ExtensionFactory } from "@crustjs/core";
import {
	buildCommandDocumentation,
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/core/tooling";
import type { CommandDocumentation } from "@crustjs/core/tooling";

import { MAN } from "./id.ts";
import { manPageName, renderCommandPage } from "./mdoc.ts";

export interface ManOptions {
	/** Manual section. Defaults to 1. */
	readonly section?: number | undefined;
}

/** Adds build-time mdoc generation: one page per visible command, as `git-commit(1)`. */
export const man: ExtensionFactory<[options?: ManOptions]> = /* @__PURE__ */ defineExtension(
	MAN,
).factory((extension, options = {}) => {
	// `crust build` runs build hooks from source; literal property access lets a Crust-built
	// bundle fold this and drop the page renderer. A conditional, not an early return, which a
	// bundler does not follow.
	return process.env.CRUST_INTERNAL_BUILD === "1"
		? extension
		: extension.build(async ({ snapshot }) => {
				const section = options.section ?? 1;
				const pages: Array<BuildFile> = [];
				const visit = (command: CommandDocumentation, parent?: CommandDocumentation) => {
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
					for (const child of command.children) {
						visit(child, command);
					}
				};
				visit(buildCommandDocumentation(snapshot));
				return pages;
			});
});
