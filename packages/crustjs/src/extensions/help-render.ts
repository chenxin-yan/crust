import { padEnd, stringWidth } from "@crustjs/format";
import { bold, createStyle, cyan, dim, green, yellow } from "@crustjs/style";
import type { StyleOptions } from "@crustjs/style";

import {
	buildCommandDocumentation,
	formatDescription,
	listedChildren,
} from "../command/documentation.ts";
import type { DocumentationFlag, UsageSegment } from "../command/documentation.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import { sectionsFor } from "../sections.ts";

const FLAG_COLUMN_WIDTH = 28;
const ARG_COLUMN_WIDTH = 18;
const COMMAND_COLUMN_WIDTH = 10;
const MIN_DESCRIPTION_WIDTH = 16;
const STACKED_INDENT = "      ";

function helpStyles(output: StyleOptions["output"]) {
	const paint = createStyle({ output });
	return {
		bold: paint(bold),
		cyan: paint(cyan),
		dim: paint(dim),
		green: paint(green),
		heading: paint(cyan, bold),
		optional: paint(yellow, dim),
		yellow: paint(yellow),
	};
}

type HelpStyles = ReturnType<typeof helpStyles>;

function formatArgText(paint: HelpStyles, text: string, required: boolean): string {
	return required ? paint.yellow(text) : paint.optional(text);
}

const USAGE_SEGMENT_COLORS = {
	path: "green",
	custom: "green",
	command: "cyan",
	exclusive: "cyan",
	options: "cyan",
} as const satisfies Record<Exclude<UsageSegment["kind"], "arg">, keyof HelpStyles>;

function formatUsageSegment(paint: HelpStyles, segment: UsageSegment): string {
	return segment.kind === "arg"
		? formatArgText(paint, segment.text, segment.required)
		: paint[USAGE_SEGMENT_COLORS[segment.kind]](segment.text);
}

/**
 * `text` without escape sequences, for help written where no ANSI goes (a pipe, `TERM=dumb`):
 * styling applied when a module loaded would otherwise stay. `node:util` loads only for text
 * that has an escape byte, which help without such styling never does.
 */
function stripStyling(text: string): string {
	return text.includes("\u001B") || text.includes("\u009B")
		? process.getBuiltinModule("node:util").stripVTControlCharacters(text)
		: text;
}

const sgr = /* @__PURE__ */ new RegExp(String.raw`(\x1b\[|\x9b)([\d;:]*)m`, "g");

/** Whether an SGR parameter sets or resets a foreground, background or underline color. */
function setsColor(code: number): boolean {
	return (code >= 30 && code <= 49) || (code >= 90 && code <= 107) || code === 58 || code === 59;
}

/**
 * `text` without the colors its SGR sequences set, for a terminal with colors off (`NO_COLOR`,
 * `--no-color`). Bold, underline and hyperlinks stay, as they do in `@crustjs/style` and in help's
 * own headings: `NO_COLOR` asks for no color and nothing more (https://no-color.org).
 */
function dropColors(text: string): string {
	return text.replaceAll(sgr, (_sequence, introducer: string, parameters: string) => {
		const all = parameters.split(";");
		const kept: Array<string> = [];
		for (let index = 0; index < all.length; index++) {
			const parameter = all[index] ?? "";
			const code = Number.parseInt(parameter, 10);
			if (!setsColor(code)) {
				kept.push(parameter);
			} else if ((code === 38 || code === 48 || code === 58) && !parameter.includes(":")) {
				// Written with semicolons, an extended color's mode and values are the next parameters.
				const mode = all[index + 1];
				index += mode === "5" ? 2 : mode === "2" ? 4 : 0;
			}
		}
		return kept.length === 0 ? "" : `${introducer}${kept.join(";")}m`;
	});
}

/** Break `text` at spaces into lines of at most `width` columns; a longer word keeps a line of its own. */
function wrap(text: string, width: number): Array<string> {
	const lines: Array<string> = [];
	let line = "";
	for (const word of text.split(" ")) {
		if (line !== "" && stringWidth(line) + 1 + stringWidth(word) > width) {
			lines.push(line);
			line = word;
		} else {
			line = line === "" ? word : `${line} ${word}`;
		}
	}
	return [...lines, line];
}

/** Rows under one heading each; consecutive rows with the same heading share it. */
type Row = readonly [heading: string, label: string, description: string];

function formatRows(
	paint: HelpStyles,
	width: number,
	rows: ReadonlyArray<Row>,
	columns: number | undefined,
): Array<Array<string>> {
	if (rows.length === 0) {
		return [];
	}
	// A label wider than the column widens it, keeping two spaces before every description.
	const column = Math.max(width, ...rows.map(([, label]) => stringWidth(label) + 1));
	const indent = " ".repeat(column + 3);
	const sections: Array<Array<string>> = [];
	for (const [heading, label, description] of rows) {
		const title = paint.heading(`${heading}:`);
		let section = sections.at(-1);
		if (section?.[0] !== title) {
			section = [title];
			sections.push(section);
		}
		if (columns === undefined) {
			section.push(`  ${padEnd(label, column)} ${description}`.trimEnd());
			continue;
		}
		// Lines stay within `columns`; with less room than this beside the labels, descriptions move below them.
		const stacked = columns - indent.length < MIN_DESCRIPTION_WIDTH;
		const lineIndent = stacked ? STACKED_INDENT : indent;
		const lines = description
			.split("\n")
			.flatMap((line) => wrap(line, columns - lineIndent.length));
		if (stacked) {
			section.push(
				`  ${label}`,
				...(description === "" ? [] : lines.map((line) => (lineIndent + line).trimEnd())),
			);
			continue;
		}
		const [first, ...rest] = lines;
		section.push(
			`  ${padEnd(label, column)} ${first}`.trimEnd(),
			...rest.map((line) => indent + line),
		);
	}
	return sections;
}

function formatCommandLabel(paint: HelpStyles, meta: CommandSnapshot["meta"]): string {
	const name = paint.green(meta.name);
	return !meta.aliases?.length ? name : `${name} (${meta.aliases.join(", ")})`;
}

function formatFlagLabel(paint: HelpStyles, flag: DocumentationFlag): string {
	const value = flag.valueName === undefined ? "" : ` <${flag.valueName}>`;
	// clap marks a count flag as repeatable the same way.
	const repeats = flag.repeatable ? "..." : "";
	return paint.cyan(flag.spellings.join(", ") + value + repeats);
}

export function renderHelpText(
	command: CommandSnapshot,
	path: ReadonlyArray<string> | undefined,
	consumer: string,
	columns: number | undefined,
	output: StyleOptions["output"],
): string {
	const paint = helpStyles(output);
	const model = buildCommandDocumentation(command, path);
	// Listed from static metadata, not `model.children`: documenting a child would build it,
	// running its recipe.
	const children = listedChildren(command);
	const heading = model.path.join(" ");
	const description = formatDescription(model, paint.dim);
	const lines = [
		description ? `${paint.bold(heading)} - ${paint.dim(description)}` : paint.bold(heading),
		"",
		paint.heading("Usage:"),
		`  ${model.usageSegments.map((segment) => formatUsageSegment(paint, segment)).join(" ")}`,
	];
	if (model.examples.length > 0) {
		lines.push("", paint.heading("Examples:"), ...model.examples.map((example) => `  ${example}`));
	}
	if (model.aliases.length > 0) {
		lines.push("", paint.heading("Aliases:"), `  ${model.aliases.join(", ")}`);
	}
	const ungrouped = children.some((child) => child.heading !== undefined)
		? "Additional commands"
		: "Commands";
	for (const section of [
		...formatRows(
			paint,
			COMMAND_COLUMN_WIDTH,
			children.map(
				({ meta, heading: childHeading }) =>
					[
						childHeading ?? ungrouped,
						formatCommandLabel(paint, meta),
						// Not `meta` itself: an Extension's `meta` field may share a name formatDescription reads.
						formatDescription(
							{ description: meta.description, deprecated: meta.deprecated },
							paint.dim,
						),
					] as const,
			),
			columns,
		),
		...formatRows(
			paint,
			ARG_COLUMN_WIDTH,
			model.args.map(
				(arg) =>
					[
						"Arguments",
						formatArgText(paint, arg.token, arg.required),
						// Not `arg` itself: an Extension's argument field may share a name formatDescription reads.
						formatDescription(
							{ description: arg.description, default: arg.default, choices: arg.choices },
							paint.dim,
						),
					] as const,
			),
			columns,
		),
		...formatRows(
			paint,
			FLAG_COLUMN_WIDTH,
			model.flags.map(
				(flag) =>
					[
						flag.inherited ? "Global options" : (flag.heading ?? "Options"),
						formatFlagLabel(paint, flag),
						[formatDescription(flag, paint.dim), flag.required && paint.dim("[required]")]
							.filter(Boolean)
							.join(" "),
					] as const,
			),
			columns,
		),
	]) {
		lines.push("", ...section);
	}
	for (const section of sectionsFor(model.sections, consumer)) {
		lines.push(
			"",
			paint.heading(`${section.title}:`),
			...section.body.split("\n").map((l) => `  ${l}`),
		);
	}
	const text = lines.join("\n");
	// A helper returns its text unchanged exactly when what it adds is off. What a description, an
	// example or a section body carries follows the same two switches as help's own styling: all
	// of it stays with colors on, only colors go with them off, and nothing stays where no ANSI goes.
	if (paint.cyan(" ") !== " ") {
		return text;
	}
	return paint.bold(" ") === " " ? stripStyling(text) : dropColors(text);
}
