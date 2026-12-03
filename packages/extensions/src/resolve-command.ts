import { CrustError } from "@crustjs/core";
import type { CommandSnapshot } from "@crustjs/core";
import { isListed } from "@crustjs/core/tooling";

/** A command {@link resolveCommand} found, and its canonical path below the root. */
interface ResolvedCommand {
	readonly command: CommandSnapshot;
	readonly path: ReadonlyArray<string>;
}

/**
 * Resolve `path` (canonical names or aliases, like routing) under `root`. Hidden
 * commands resolve too.
 *
 * @returns The command and its canonical path below `root`
 * @throws {CrustError} `COMMAND_NOT_FOUND` naming the path up to the unknown segment
 */
export function resolveCommand(
	root: CommandSnapshot,
	path: ReadonlyArray<string>,
): ResolvedCommand {
	let command = root;
	const canonical: Array<string> = [];
	for (const segment of path) {
		const named = Object.hasOwn(command.subCommands, segment)
			? command.subCommands[segment]
			: undefined;
		const match = named
			? ([segment, named] as const)
			: Object.entries(command.subCommands).find(([, child]) =>
					child.meta.aliases?.includes(segment),
				);
		if (!match) {
			const subCommands = command.subCommands;
			const details = {
				input: segment,
				available: Object.entries(subCommands)
					.filter(([, child]) => isListed(child))
					.map(([name]) => name),
				commandPath: [root.meta.name, ...canonical],
				parentCommand: command,
			};
			// Not enumerable, as on the error Core raises: read by renderers, left out of its JSON.
			Object.defineProperty(details, "parentCommand", { enumerable: false });
			throw new CrustError(
				"COMMAND_NOT_FOUND",
				`Unknown command "${[...canonical, segment].join(" ")}".`,
				details,
			);
		}
		canonical.push(match[0]);
		command = match[1];
	}
	return { command, path: canonical };
}
