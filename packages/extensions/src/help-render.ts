import type { CommandSnapshot } from "@crustjs/core";
import { buildCommandDocumentation, formatDescription, sectionsFor } from "@crustjs/core/tooling";
import type { CommandDocumentation, DocumentationFlag, UsageSegment } from "@crustjs/core/tooling";
import { createPlainStyle, padEnd, stringWidth, stripAnsi } from "@crustjs/style";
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

/** A description as help lays it out: as written, or without its styling once colors are off. */
type Tidy = <T extends string | undefined>(text: T) => T | string;

/**
 * `text` without escape sequences, for help printed with colors off: styling applied when a
 * module loaded would otherwise stay. Descriptions are stripped before help wraps them and adds
 * to them, since a break inside a sequence leaves two halves that no longer strip. Each line on
 * its own: a sequence that never ends, such as a cut-off hyperlink, runs to the end of what is
 * stripped. Not `node:util`'s stripper: it eats the letter after a character-set selection,
 * leaves the payload of a C1 hyperlink, and costs Bun about 2 ms to load.
 */
function stripLines<T extends string | undefined>(text: T): T | string {
	return text === undefined ? text : text.split("\n").map(stripAnsi).join("\n");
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

function formatCommandDescription(
	tidy: Tidy,
	note: (annotation: string) => string,
	command: CommandDocumentation,
): string {
	return formatDescription(
		tidy(command.description),
		undefined,
		undefined,
		note,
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
	const styled = createPlainStyle(isTTY === undefined ? undefined : { overrides: { isTTY } });
	// A color helper returns its text unchanged exactly when colors are off; help then prints
	// no ANSI at all (`NO_COLOR`, `--no-color`, a pipe): no bold or dim of its own, and none that a
	// description, an example or a section body carries.
	const plain = styled.cyan(" ") === " ";
	const paint = plain ? createPlainStyle({ mode: "never" }) : styled;
	const tidy: Tidy = plain ? stripLines : (text) => text;
	// An annotation such as `[deprecated: …]` or `[default: …]` holds authored text too.
	const note = (annotation: string) => paint.dim(tidy(annotation));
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
	const description = formatCommandDescription(tidy, note, model);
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
						formatCommandDescription(tidy, note, child),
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
						formatDescription(tidy(arg.description), arg.default, arg.choices, note),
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
								tidy(flag.description),
								flag.default,
								flag.choices,
								note,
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
	if (!plain) {
		return text;
	}
	// What is neither wrapped nor annotated, such as an example or a section body, is stripped here.
	return stripLines(text);
}
