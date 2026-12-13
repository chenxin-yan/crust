import type { CommandSnapshot, CrustCommandContext } from "@crustjs/core";
import { builtEntryName } from "@crustjs/core/tooling";
import { padEnd, stringWidth } from "@crustjs/style";
import { createSearchIndex } from "@crustjs/utils/search";

import { searchCatalog } from "./search-catalog.ts";
import type { SearchMatch } from "./search.ts";

/** The five visible commands under `root` that best match `task`, best first, ties in command tree order. */
export function searchCommands(
	root: CommandSnapshot | string,
	task: string,
): ReadonlyArray<SearchMatch> {
	const search = createSearchIndex(
		searchCatalog(root),
		([path, , description, otherNames, details]) => ({
			names: [...path, ...otherNames],
			descriptions: [description ?? undefined],
			details,
		}),
	);
	return search(task, 5).map(([path, hasAction, description]) => {
		const command = [typeof root === "string" ? root : root.meta.name, ...path].join(" ");
		return description === null ? { command, hasAction } : { command, description, hasAction };
	});
}

export function runSearch(context: CrustCommandContext, task: string): ReadonlyArray<SearchMatch> {
	const matches = searchCommands(builtEntryName(context) ?? context.rootCommand, task);
	context.stdout(formatMatches(matches, task));
	return matches;
}

/** One line per match: the command, padded to the widest, then its description on the same line. */
export function formatMatches(matches: ReadonlyArray<SearchMatch>, task: string): string {
	if (matches.length === 0) {
		return `No command matches ${JSON.stringify(task)}.`;
	}
	const width = Math.max(...matches.map((match) => stringWidth(match.command)));
	return matches
		.map((match) =>
			match.description === undefined
				? match.command
				: `${padEnd(match.command, width)}  ${match.description.replaceAll(/\s*[\r\n]+\s*/g, " ")}`,
		)
		.join("\n");
}
