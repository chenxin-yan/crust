import type { CommandSnapshot } from "@crustjs/core";
import {
	buildCommandDocumentation,
	commandInputSchema,
	formatDescription,
	sectionsFor,
} from "@crustjs/core/tooling";
import type { CommandDocumentation, DocumentationFlag } from "@crustjs/core/tooling";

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
	// A declared value name says more than the type the label already gives.
	const value =
		flag.valueName === undefined || flag.valueName === flag.type ? "" : ` <${flag.valueName}>`;
	return item(
		flag.spellings
			.map((spelling, index, all) => `\`${spelling}${index === all.length - 1 ? value : ""}\``)
			.join(", "),
		valueLabel(flag.type, flag.multiple, flag.required),
		formatDescription(
			flag.description,
			flag.default,
			flag.choices,
			undefined,
			flag.env,
			flag.deprecated,
		),
	);
}

/**
 * Compact Markdown index of every visible command: usage, description, args,
 * flags, and the documentation sections visible to `consumer`. A flag every
 * command inherits, documented alike in each, is listed once, before the commands.
 */
export function renderCommandIndex(root: CommandSnapshot, consumer: string): string {
	const commands: Array<CommandDocumentation> = [];
	const collect = (doc: CommandDocumentation) => {
		commands.push(doc);
		for (const child of doc.children) {
			collect(child);
		}
	};
	const rootDoc = buildCommandDocumentation(root);
	collect(rootDoc);
	// Two Contexts may each own a flag of one name, so the name alone does not make it shared.
	const globals = rootDoc.flags.filter(
		(flag) =>
			flag.inherited &&
			commands.every((doc) =>
				doc.flags.some(
					(other) =>
						other.inherited && other.name === flag.name && flagItem(other) === flagItem(flag),
				),
			),
	);
	const shared = new Set(globals.map((flag) => flag.name));
	const lines = [`# ${root.meta.name}`];
	if (globals.length > 0) {
		lines.push("", "Global flags, accepted by every command below:", "", ...globals.map(flagItem));
	}
	for (const doc of commands) {
		lines.push("", `## \`${doc.usage}\``);
		const description = formatDescription(
			doc.description,
			undefined,
			undefined,
			undefined,
			undefined,
			doc.deprecated,
		);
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
						`\`${arg.token}\``,
						valueLabel(arg.type, false, false),
						formatDescription(arg.description, arg.default, arg.choices),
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
			lines.push("", `### ${section.title}`, "", section.body);
		}
	}
	return lines.join("\n");
}
