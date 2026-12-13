import { padEnd, stringWidth } from "@crustjs/format";
import { createSearchIndex } from "@crustjs/utils/search";

import type { CrustCommandContext } from "../command/crust.ts";
import { builtEntryName } from "../command/execute-invocation.ts";
import { projectCatalog, readCatalog } from "./search-catalog.ts";
import type { SearchMatch } from "./search.ts";

/** The five visible commands under the root that best match `task`, best first, ties in command tree order. */
export function searchCommands(
	context: Pick<CrustCommandContext, "rootCommand">,
	task: string,
	entry?: string,
): ReadonlyArray<SearchMatch> {
	const search = createSearchIndex(
		typeof __CRUST_ENTRY__ !== "undefined" && entry !== undefined
			? readCatalog(entry)
			: projectCatalog(context.rootCommand),
		([path, , description, otherNames, details]) => ({
			names: [...path, ...otherNames],
			descriptions: [description ?? undefined],
			details,
		}),
	);
	const bin = entry ?? context.rootCommand.meta.name;
	return search(task, 5).map(([path, hasAction, description]) => {
		const command = [bin, ...path].join(" ");
		return description === null ? { command, hasAction } : { command, description, hasAction };
	});
}

export function runSearch(context: CrustCommandContext, task: string): ReadonlyArray<SearchMatch> {
	const matches = searchCommands(context, task, builtEntryName(context));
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
