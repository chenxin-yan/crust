import {
	markdownCodeBlock,
	markdownCodeSpan,
	markdownFlagSpellings,
} from "@crustjs/utils/markdown";

import { commandInputSchema } from "../command/command-input.ts";
import {
	buildCommandDocumentation,
	formatDescription,
	sharedInheritedFlags,
	walkCommandDocumentation,
} from "../command/documentation.ts";
import type { DocumentationFlag } from "../command/documentation.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import { sectionsFor } from "../sections.ts";
import { resolveCommand } from "./resolve-command.ts";
import type { CommandSchema } from "./schema.ts";

/**
 * Describe the command at `path` (canonical names or aliases, like routing) under `root`.
 * Hidden commands resolve too.
 *
 * @throws {CrustError} `COMMAND_NOT_FOUND` naming the path up to the unknown segment
 */
export function commandSchema(root: CommandSnapshot, path: ReadonlyArray<string>): CommandSchema {
	const { command, path: canonical } = resolveCommand(root, path);
	const input = commandInputSchema(command, canonical);
	return command.outputSchema ? { input, output: command.outputSchema } : { input };
}

function valueLabel(type: string | undefined, multiple: boolean, required: boolean): string {
	const parts = [
		...(type ? [type] : []),
		...(multiple ? ["multiple"] : []),
		...(required ? ["required"] : []),
	];
	return parts.length === 0 ? "" : ` (${parts.join(", ")})`;
}

function item(token: string, label: string, description: string): string {
	return `- ${token}${label}${description ? `: ${description}` : ""}`;
}

function flagItem(flag: DocumentationFlag): string {
	return item(
		markdownFlagSpellings(flag),
		valueLabel(flag.type, flag.repeatable, flag.required),
		formatDescription(flag),
	);
}

/**
 * Compact Markdown index of every visible command: usage, description, args,
 * flags, and the documentation sections visible to `consumer`. A flag every
 * command inherits, documented alike in each, is listed once, before the commands.
 */
export function renderCommandIndex(root: CommandSnapshot, consumer: string): string {
	const commands = Array.from(
		walkCommandDocumentation(buildCommandDocumentation(root)),
		({ command }) => command,
	);
	const globals = sharedInheritedFlags(commands);
	const shared = new Set(globals.map((flag) => flag.name));
	const lines = [`# ${root.meta.name}`];
	if (globals.length > 0) {
		lines.push("", "Global flags, accepted by every command below:", "", ...globals.map(flagItem));
	}
	for (const doc of commands) {
		lines.push("", `## ${markdownCodeSpan(doc.usage)}`);
		const description = formatDescription(doc);
		if (description) {
			lines.push("", description);
		}
		if (doc.examples.length > 0) {
			lines.push("", "Examples:", "", "```", ...doc.examples, "```");
		}
		if (doc.args.length > 0) {
			lines.push("", "Arguments:", "");
			for (const arg of doc.args) {
				lines.push(
					item(
						markdownCodeSpan(arg.token),
						valueLabel(arg.type, false, false),
						// Not `arg` itself: an Extension's argument field may share a name formatDescription reads.
						formatDescription({
							description: arg.description,
							default: arg.default,
							choices: arg.choices,
						}),
					),
				);
			}
		}
		let heading: string | undefined;
		for (const flag of doc.flags) {
			if (flag.inherited && shared.has(flag.name)) {
				continue;
			}
			const next = flag.inherited ? "Global flags" : (flag.heading ?? "Flags");
			if (next !== heading) {
				lines.push("", `${(heading = next)}:`, "");
			}
			lines.push(flagItem(flag));
		}
		for (const section of sectionsFor(doc.sections, consumer)) {
			lines.push(
				"",
				`### ${section.title}`,
				"",
				section.literal ? markdownCodeBlock(section.body) : section.body,
			);
		}
	}
	return lines.join("\n");
}
