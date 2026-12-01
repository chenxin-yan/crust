// ────────────────────────────────────────────────────────────────────────────
// Markdown renderers — produce distributable skill files from Core command documentation
// ────────────────────────────────────────────────────────────────────────────

import { posix } from "node:path";

import { buildCommandDocumentation, formatDescription, sectionsFor } from "@crustjs/core/tooling";
import type {
	CommandDocumentation,
	CommandSnapshot,
	DocumentationArg,
	DocumentationFlag,
} from "@crustjs/core/tooling";
import type { BaseValueType } from "@crustjs/utils/primitive";

import { SKILL_MD } from "./bundle.ts";
import { SKILLS } from "./id.ts";
import type { RenderedFile, SkillMeta } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Text escaping helpers
// ────────────────────────────────────────────────────────────────────────────

/**
 * Escapes a string for safe use as a YAML scalar value.
 *
 * Wraps the value in double quotes if it contains characters that would
 * break plain YAML scalars (colons, hash signs, brackets, quotes, etc.).
 * Internal double quotes are escaped with a backslash.
 */
function escapeYaml(value: string): string {
	// Characters that make a plain YAML scalar ambiguous
	if (/[:#[\]{}&*!|>'"`,@?\\]|^\s|\s$|^---|[\n\r]/.test(value)) {
		return JSON.stringify(value);
	}
	return value;
}

/**
 * Escapes text intended for markdown table cells.
 *
 * Unescaped `|` characters and line breaks break markdown table structure.
 * This replaces `|` with `\|` (leaving already-escaped `\|` sequences
 * untouched) and folds line breaks into single spaces.
 */
function escapeTableCell(value: string): string {
	// Replace | that is NOT preceded by \
	return value.replaceAll(/(?<!\\)\|/g, String.raw`\|`).replaceAll(/\s*[\r\n]\s*/g, " ");
}

// ────────────────────────────────────────────────────────────────────────────
// Entry point
// ────────────────────────────────────────────────────────────────────────────

/**
 * Renders a complete set of skill files from a Command Snapshot and metadata.
 *
 * Produces:
 * - `SKILL.md` — entrypoint with frontmatter and lazy-load instructions
 * - `commands/` — per-command markdown files mirroring the command hierarchy
 *
 * Command names are trimmed and lowercased for file names and invocations; children and
 * flags render alphabetically, and only sections whose audience includes skills render.
 * Runnable commands with an output JSON Schema (from `.output()`) document it.
 *
 * @param snapshot - Command Snapshot of the root command
 * @param meta - Skill metadata for frontmatter and naming
 * @returns Array of rendered files ready for writing
 */
export function renderSkill(snapshot: CommandSnapshot, meta: SkillMeta): Array<RenderedFile> {
	const root = buildCommandDocumentation(snapshot);
	assertCommandFiles(root, new Map());
	const files: Array<RenderedFile> = [];

	// Collect all command nodes from the tree (including the root)
	const allCommands = collectCommands(root, undefined);
	// A flag every runnable command inherits, documented alike in each, is documented once, in
	// SKILL.md. Two Contexts may each own a flag of one name, so the name alone is not enough.
	const [first, ...others] = allCommands.flatMap(({ node }) => (node.hasAction ? [node] : []));
	const globalFlags = (first?.flags ?? []).filter(
		(flag) =>
			flag.inherited &&
			others.every((node) =>
				node.flags.some(
					(other) =>
						other.inherited && other.name === flag.name && flagRow(other) === flagRow(flag),
				),
			),
	);
	const shared = new Set(globalFlags.map((flag) => flag.name));

	// 1. SKILL.md — entrypoint
	files.push({
		path: SKILL_MD,
		content: renderSkillMd(
			root,
			meta,
			allCommands.map(({ node }) => node),
			globalFlags,
		),
	});

	// 2. commands/ — per-command markdown files
	for (const { node, parent } of allCommands) {
		files.push({
			path: commandFilePath(node),
			content: renderCommand(node, parent, shared),
		});
	}

	return files;
}

// ────────────────────────────────────────────────────────────────────────────
// Tree traversal helpers
// ────────────────────────────────────────────────────────────────────────────

/** A documentation node with its parent. */
interface CollectedCommand {
	readonly node: CommandDocumentation;
	readonly parent: CommandDocumentation | undefined;
}

/**
 * Collects all nodes in the documentation tree via depth-first traversal.
 * Includes the root node and all descendants.
 */
function collectCommands(
	node: CommandDocumentation,
	parent: CommandDocumentation | undefined,
): Array<CollectedCommand> {
	const collected: Array<CollectedCommand> = [{ node, parent }];
	for (const child of sortedChildren(node)) {
		collected.push(...collectCommands(child, node));
	}
	return collected;
}

function sortedChildren(node: CommandDocumentation): Array<CommandDocumentation> {
	return node.children.toSorted((a, b) => a.name.localeCompare(b.name));
}

function normalizeName(raw: string): string {
	return raw.trim().toLowerCase();
}

/** Raw command names that become file-name segments under `commands/`; the root keeps its own. */
function fileSegments(node: CommandDocumentation): ReadonlyArray<string> {
	return node.path.length <= 1 ? [node.name] : node.path.slice(1);
}

/**
 * Computes the file path for a command node within the `commands/` directory.
 *
 * The root command maps to `commands/<root-name>.md`.
 * Subcommands strip the root prefix:
 *   `["cli", "remote", "add"]` → `commands/remote/add.md`
 */
function commandFilePath(node: CommandDocumentation): string {
	return `commands/${fileSegments(node).map(normalizeName).join("/")}.md`;
}

/**
 * Core accepts any non-empty command name, but each one becomes a file-name segment under
 * `commands/`. Rejects names that would traverse out of it or that normalize onto another
 * command's file or directory, before any output is replaced.
 */
function assertCommandFiles(node: CommandDocumentation, owners: Map<string, string>): void {
	const segments = fileSegments(node);
	for (const raw of segments) {
		const segment = normalizeName(raw);
		if (segment === "." || segment === ".." || /[/\\\0]/.test(segment)) {
			throw new Error(
				`Cannot generate skills for command name "${raw}": it must be a single file-name segment, without "/" or "\\" and not "." or "..".`,
			);
		}
	}
	// A nested command's directory `commands/<path>` must not collide with another `<name>.md` file.
	const hasDirectory = node.path.length > 1 && node.children.length > 0;
	// Windows rules apply to the names actually created: this command's `<name>.md` file and, for a
	// nested group, its `<name>` directory. Ancestor directories are checked at their own nodes.
	const raw = segments.at(-1) ?? node.name;
	const name = normalizeName(raw);
	for (const generated of hasDirectory ? [`${name}.md`, name] : [`${name}.md`]) {
		if (
			// oxlint-disable-next-line eslint/no-control-regex -- Windows forbids ASCII control characters in file names, so the check must match them.
			/[<>:"|?*\u0000-\u001f]/.test(generated) ||
			generated.endsWith(".") ||
			/^(con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\.|$)/.test(
				generated,
			)
		) {
			throw new Error(
				`Cannot generate skills for command name "${raw}": generated name "${generated}" is not a portable file name (Windows-reserved name or character, or trailing dot).`,
			);
		}
	}
	const invocation = node.path.join(" ");
	const file = commandFilePath(node);
	for (const path of hasDirectory ? [file, file.slice(0, -".md".length)] : [file]) {
		// APFS treats canonically equivalent Unicode spellings as the same path.
		const key = path.normalize("NFC");
		const owner = owners.get(key);
		if (owner !== undefined) {
			throw new Error(
				`Cannot generate skills: commands "${owner}" and "${invocation}" both render to "${path}".`,
			);
		}
		owners.set(key, invocation);
	}
	for (const child of node.children) {
		assertCommandFiles(child, owners);
	}
}

/**
 * Builds the full invocation string for a command.
 * Example: `my-cli remote add`
 */
function commandInvocation(node: CommandDocumentation): string {
	return node.path.map(normalizeName).join(" ");
}

/** Displayed value type; `integer` and `count` show as themselves, other richer Core types as `string`. */
function displayType(
	type: DocumentationArg["type"] | DocumentationFlag["type"],
): BaseValueType | "integer" | "count" {
	if (type === "integer" || type === "count") {
		return type;
	}
	return type === "number" || type === "boolean" ? type : "string";
}

/**
 * Computes a relative path from one file to another within the skill directory.
 *
 * Both paths are relative to the skill root (e.g. "commands/remote/add.md").
 */
function relativePath(from: string, to: string): string {
	return posix.relative(posix.dirname(from), to);
}

// ────────────────────────────────────────────────────────────────────────────
// SKILL.md renderer
// ────────────────────────────────────────────────────────────────────────────

/**
 * Renders the `SKILL.md` entrypoint file with YAML frontmatter and
 * lazy-load instructions directing agents to supporting files.
 */
function renderSkillMd(
	root: CommandDocumentation,
	meta: SkillMeta,
	allNodes: Array<CommandDocumentation>,
	globalFlags: ReadonlyArray<DocumentationFlag>,
): string {
	const lines: Array<string> = [];

	// YAML frontmatter
	lines.push(
		"---",
		`name: ${escapeYaml(meta.name)}`,
		`description: ${escapeYaml(meta.description)}`,
	);
	if (meta.version !== undefined) {
		lines.push(
			"metadata:",
			// Always quoted so `1.0` stays a string rather than a YAML float.
			`  version: ${JSON.stringify(meta.version)}`,
		);
	}
	lines.push(
		"---",
		"",

		// Title and overview
		`# ${meta.name}`,
		"",
	);
	if (root.description) {
		lines.push(root.description, "");
	}

	// When-to-use guidance for agents
	lines.push(
		`You should use this skill when you need accurate help with \`${meta.name}\` commands, including command selection, syntax, arguments, flags, defaults, and subcommands.`,
		"",

		// Agent workflow for navigating command documentation
		"## How to Use This Skill",
		"",
		"1. You must find the command that best matches the user's task from the Command Reference below.",
		"2. You must check the `Type` column before suggesting execution: `runnable` and `runnable, group` commands can be executed, while `group` commands are organizational only.",
		"3. You should read only the linked file or files you need from `commands/`.",
		"4. You must read a command's file before answering a command-specific question or suggesting that command.",
		`5. You must treat the command file${globalFlags.length > 0 ? ", with the Global Flags below," : ""} as the source of truth for usage, arguments, flags, aliases, and defaults.`,
		"6. If a flag, argument, alias, or default is not documented there, you must say it is not documented instead of guessing.",
		"",

		// Lazy-load table for command docs
		"## Command Reference",
		"",
		"You should use this table to locate the command file you need.",
		"",
		...renderCommandReferenceTable(allNodes),
		"",
	);

	if (globalFlags.length > 0) {
		lines.push(
			"## Global Flags",
			"",
			"Every runnable command above also accepts these flags.",
			"",
			...renderFlagsTable(globalFlags.toSorted((a, b) => a.name.localeCompare(b.name))),
			"",
		);
	}

	// Root command details (if runnable)
	if (root.hasAction) {
		lines.push("## Usage", "");
		const rootFile = commandFilePath(root);
		lines.push(
			`The root command is directly executable. You should see [${normalizeName(root.name)}](${rootFile}) for usage details.`,
			"",
		);
	}

	return lines.join("\n");
}

// ────────────────────────────────────────────────────────────────────────────
// Command reference renderer
// ────────────────────────────────────────────────────────────────────────────

/**
 * Renders a markdown table mapping all command paths to their
 * documentation file paths.
 */
function renderCommandReferenceTable(allNodes: Array<CommandDocumentation>): Array<string> {
	const lines: Array<string> = [];

	lines.push(
		"| Command | Type | Description | Documentation |",
		"| ------- | ---- | ----------- | ------------- |",
	);

	for (const node of allNodes) {
		const invocation = commandInvocation(node);
		const filePath = commandFilePath(node);
		const type = commandType(node);
		const description = escapeTableCell(node.description || "-");
		lines.push(`| \`${invocation}\` | ${type} | ${description} | [${filePath}](${filePath}) |`);
	}

	return lines;
}

/**
 * Returns a human-readable label for the command type.
 */
function commandType(node: CommandDocumentation): string {
	if (node.hasAction && node.children.length > 0) {
		return "runnable, group";
	}
	if (node.hasAction) {
		return "runnable";
	}
	return "group";
}

// ────────────────────────────────────────────────────────────────────────────
// Command renderer
// ────────────────────────────────────────────────────────────────────────────

/** Renders a command markdown file with its runnable details and child links. */
function renderCommand(
	node: CommandDocumentation,
	parent: CommandDocumentation | undefined,
	shared: ReadonlySet<string>,
): string {
	const lines = [...renderCommandHeading(node), ...renderCommandSections(node)];
	if (node.hasAction) {
		lines.push(...renderRunnableCommandSections(node, shared));
	} else {
		lines.push(...renderExamples(node));
	}
	if (node.children.length > 0) {
		lines.push(...renderSubcommandLinks(node, commandFilePath(node)));
	}
	lines.push(...renderNavigation(node, parent));
	return lines.join("\n");
}

// ────────────────────────────────────────────────────────────────────────────
// Shared rendering helpers
// ────────────────────────────────────────────────────────────────────────────

function renderCommandHeading(node: CommandDocumentation): Array<string> {
	const lines = [`# \`${commandInvocation(node)}\``, ""];

	if (node.description) {
		lines.push(node.description, "");
	}

	return lines;
}

function renderCommandSections(node: CommandDocumentation): Array<string> {
	return sectionsFor(node.sections, SKILLS).flatMap((section) => [
		`## ${section.title}`,
		section.body,
		"",
	]);
}

function renderRunnableCommandSections(
	node: CommandDocumentation,
	shared: ReadonlySet<string>,
): Array<string> {
	const lines = ["## Usage", "", "```", node.usage, "```", "", ...renderExamples(node)];

	if (node.args.length > 0) {
		lines.push("## Arguments", "", ...renderArgsTable(node.args), "");
	}

	const flags = node.flags
		.filter((flag) => !(flag.inherited && shared.has(flag.name)))
		.toSorted((a, b) => a.name.localeCompare(b.name));
	if (flags.length > 0) {
		lines.push("## Flags", "", ...renderFlagsTable(flags), "");
	}
	if (shared.size > 0) {
		lines.push(
			`The [Global Flags](${relativePath(commandFilePath(node), SKILL_MD)}#global-flags) apply too.`,
			"",
		);
	}

	const { outputSchema } = node.snapshot;
	if (outputSchema) {
		// The dialect URI is noise for agents; `$defs` references still resolve from the root.
		const { $schema: _dialect, ...shape } = outputSchema;
		lines.push(
			"## Output",
			"",
			"The command's result matches this JSON Schema:",
			"",
			"```json",
			JSON.stringify(shape),
			"```",
			"",
		);
	}

	lines.push(
		"## Command Documentation Authority",
		"",
		`You must treat only the arguments, flags, options, aliases, and defaults documented in this file${shared.size > 0 ? " and in the Global Flags" : ""} as supported for this command.`,
		"You must not infer or invent additional command-line options.",
		"",
	);

	return lines;
}

function renderExamples(node: CommandDocumentation): Array<string> {
	return node.examples.length === 0 ? [] : ["## Examples", "", "```", ...node.examples, "```", ""];
}

function renderSubcommandLinks(node: CommandDocumentation, filePath: string): Array<string> {
	const lines = ["## Subcommands", ""];

	for (const child of sortedChildren(node)) {
		const childPath = commandFilePath(child);
		const childRelative = relativePath(filePath, childPath);
		const text = formatDescription(
			child.description,
			undefined,
			undefined,
			undefined,
			undefined,
			child.deprecated,
		);
		const desc = text ? ` - ${text}` : "";
		lines.push(`- [\`${normalizeName(child.name)}\`](${childRelative})${desc}`);
	}

	lines.push("");
	return lines;
}

/**
 * Renders a markdown table for positional arguments.
 */
function renderArgsTable(args: ReadonlyArray<DocumentationArg>): Array<string> {
	const lines: Array<string> = [];

	lines.push(
		"| Argument | Type | Required | Description |",
		"| -------- | ---- | -------- | ----------- |",
	);

	for (const arg of args) {
		const name = `${arg.variadic === "afterDoubleDash" ? "-- " : ""}${arg.name}${arg.variadic ? "..." : ""}`;
		const required = arg.required ? "Yes" : "No";
		const desc = escapeTableCell(formatFieldDescription(arg));
		lines.push(`| \`${name}\` | ${displayType(arg.type)} | ${required} | ${desc} |`);
	}

	return lines;
}

/**
 * Renders a markdown table for named flags.
 */
function renderFlagsTable(flags: ReadonlyArray<DocumentationFlag>): Array<string> {
	return [
		"| Flag | Type | Required | Description |",
		"| ---- | ---- | -------- | ----------- |",
		...flags.map(flagRow),
	];
}

/** One flag's row: everything the skill says about it. */
function flagRow(flag: DocumentationFlag): string {
	// A declared value name says more than the type the next column gives.
	const value =
		flag.valueName === undefined || flag.valueName === flag.type ? "" : ` <${flag.valueName}>`;
	const name = escapeTableCell(
		flag.spellings
			.map((spelling, index, all) => `\`${spelling}${index === all.length - 1 ? value : ""}\``)
			.join(", "),
	);
	const required = flag.required ? "Yes" : "No";
	const desc = escapeTableCell(formatFieldDescription(flag));
	return `| ${name} | ${displayType(flag.type)} | ${required} | ${desc} |`;
}

function formatFieldDescription(field: DocumentationArg | DocumentationFlag): string {
	const flag = "multiple" in field ? field : undefined;
	const description = [
		field.description,
		flag?.multiple || field.type === "count" ? "Can be specified multiple times" : "",
	]
		.filter(Boolean)
		.join(". ");
	return (
		formatDescription(
			description,
			field.default,
			field.choices,
			(annotation) => `\`${annotation}\``,
			flag?.env,
			flag?.deprecated,
		) || "-"
	);
}

/**
 * Renders navigation links back to the parent command and skill entrypoint.
 */
function renderNavigation(
	node: CommandDocumentation,
	parent: CommandDocumentation | undefined,
): Array<string> {
	const lines: Array<string> = [];
	const filePath = commandFilePath(node);

	lines.push("---", "");

	if (parent) {
		const parentRelative = relativePath(filePath, commandFilePath(parent));
		lines.push(`Parent: [\`${commandInvocation(parent)}\`](${parentRelative})`, "");
	}

	// Link to SKILL.md
	const skillRelative = relativePath(filePath, SKILL_MD);
	lines.push(`[Skill Overview](${skillRelative})`, "");

	return lines;
}
