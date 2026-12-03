import type { CommandSnapshot } from "@crustjs/core";
import { buildCommandDocumentation, formatDescription, sectionsFor } from "@crustjs/core/tooling";
import type { CommandDocumentation, DocumentationFlag, UsageSegment } from "@crustjs/core/tooling";
import { createPlainStyle, padEnd, stringWidth } from "@crustjs/style";
import type { PlainStyle } from "@crustjs/style";

const FLAG_COLUMN_WIDTH = 28;
const ARG_COLUMN_WIDTH = 18;
const COMMAND_COLUMN_WIDTH = 10;
const MIN_DESCRIPTION_WIDTH = 16;
const STACKED_INDENT = "      ";

function formatArgText(paint: PlainStyle, text: string, required: boolean): string {
	return required ? paint.yellow(text) : paint.dim(paint.yellow(text));
}

const USAGE_SEGMENT_COLORS = {
	path: "green",
	custom: "green",
	command: "cyan",
	exclusive: "cyan",
	options: "cyan",
} as const satisfies Record<Exclude<UsageSegment["kind"], "arg">, keyof PlainStyle>;

function formatUsageSegment(paint: PlainStyle, segment: UsageSegment): string {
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
	paint: PlainStyle,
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
		const title = paint.bold(paint.cyan(`${heading}:`));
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

function formatCommandLabel(paint: PlainStyle, command: CommandDocumentation): string {
	const name = paint.green(command.name);
	return command.aliases.length === 0 ? name : `${name} (${command.aliases.join(", ")})`;
}

function formatFlagLabel(paint: PlainStyle, flag: DocumentationFlag): string {
	const value = flag.valueName === undefined ? "" : ` <${flag.valueName}>`;
	// clap marks a count flag as repeatable the same way.
	const repeats = flag.multiple || flag.type === "count" ? "..." : "";
	return paint.cyan(flag.spellings.join(", ") + value + repeats);
}

function formatCommandDescription(paint: PlainStyle, command: CommandDocumentation): string {
	return formatDescription(
		command.description,
		undefined,
		undefined,
		paint.dim,
		undefined,
		command.deprecated,
	);
}

export function renderHelpText(
	command: CommandSnapshot,
	path: ReadonlyArray<string> | undefined,
	consumer: string,
	columns: number | undefined,
	isTTY: boolean | undefined,
): string {
	// Styled for the stream help goes to: `undefined` reads `process.stdout`.
	const paint = createPlainStyle(isTTY === undefined ? undefined : { overrides: { isTTY } });
	// Help lists children by static metadata only; reading anything else from a
	// child would build it, running its recipe.
	const model = buildCommandDocumentation(
		{
			...command,
			subCommands: Object.fromEntries(
				Object.entries(command.subCommands).map(([name, { meta }]) => [
					name,
					{
						meta: {
							name: meta.name,
							description: meta.description,
							aliases: meta.aliases,
							hidden: meta.hidden,
							deprecated: meta.deprecated,
						},
						hasAction: false,
						args: [],
						flags: {},
						subCommands: {},
					},
				]),
			),
		},
		path,
	);
	const heading = model.path.join(" ");
	const description = formatCommandDescription(paint, model);
	const lines = [
		description ? `${paint.bold(heading)} - ${paint.dim(description)}` : paint.bold(heading),
		"",
		paint.bold(paint.cyan("Usage:")),
		`  ${model.usageSegments.map((segment) => formatUsageSegment(paint, segment)).join(" ")}`,
	];
	if (model.examples.length > 0) {
		lines.push(
			"",
			paint.bold(paint.cyan("Examples:")),
			...model.examples.map((example) => `  ${example}`),
		);
	}
	if (model.aliases.length > 0) {
		lines.push("", paint.bold(paint.cyan("Aliases:")), `  ${model.aliases.join(", ")}`);
	}
	const ungrouped = model.children.some((child) => child.heading !== undefined)
		? "Additional commands"
		: "Commands";
	for (const section of [
		...formatRows(
			paint,
			COMMAND_COLUMN_WIDTH,
			model.children.map(
				(child) =>
					[
						child.heading ?? ungrouped,
						formatCommandLabel(paint, child),
						formatCommandDescription(paint, child),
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
						formatDescription(arg.description, arg.default, arg.choices, paint.dim),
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
						[
							formatDescription(
								flag.description,
								flag.default,
								flag.choices,
								paint.dim,
								flag.env,
								flag.deprecated,
							),
							flag.required && paint.dim("[required]"),
						]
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
			paint.bold(paint.cyan(`${section.title}:`)),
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
