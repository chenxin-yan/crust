import type { CommandSnapshot } from "@crustjs/core";
import { isListed } from "@crustjs/core/tooling";
import { padEnd, stringWidth } from "@crustjs/style";
import { commandSearchItem, createSearchIndex } from "@crustjs/utils/search";

import type { SearchMatch } from "./search.ts";

/** The five visible commands under `root` that best match `task`, best first, ties in command tree order. */
export function searchCommands(root: CommandSnapshot, task: string): ReadonlyArray<SearchMatch> {
	const commands: Array<{ path: ReadonlyArray<string>; command: CommandSnapshot }> = [];
	const visit = (command: CommandSnapshot, path: ReadonlyArray<string>) => {
		if (!isListed(command)) {
			return;
		}
		commands.push({ path, command });
		for (const [name, sub] of Object.entries(command.subCommands)) {
			visit(sub, [...path, name]);
		}
	};
	visit(root, []);
	const search = createSearchIndex(
		commands.map(({ path, command }) => commandSearchItem(path, command)),
	);
	return search(task, 5).map((at) => {
		const { path, command } = commands[at]!;
		const line = [root.meta.name, ...path].join(" ");
		const { description } = command.meta;
		return description === undefined
			? { command: line, hasAction: command.hasAction }
			: { command: line, description, hasAction: command.hasAction };
	});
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
