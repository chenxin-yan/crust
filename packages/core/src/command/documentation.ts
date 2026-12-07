import { isListed } from "../sections.ts";
import type { CommandSection, DeclaredDefault, FlagEnv, VariadicMode } from "../types.ts";
import type { ArgSnapshot, CommandSnapshot, FlagSnapshot } from "./snapshot.ts";

function isNonFiniteNumber(value: DeclaredDefault): value is number {
	return typeof value === "number" && !Number.isFinite(value);
}

/** Format a declared default value for command documentation. */
export function formatDefault(value: DeclaredDefault): string {
	if (isNonFiniteNumber(value)) {
		return String(value);
	}
	if (Array.isArray(value)) {
		return value.map(String).join(", ");
	}
	return JSON.stringify(value) ?? String(value);
}

/**
 * Format a documented command, argument or flag's description and its deprecation/env/default/choice
 * annotations, each passed through `formatAnnotation`. `env` is the variable *names* only, joined
 * with commas; renderers never see their values. Pass an argument's `description`, `default` and
 * `choices`, not the argument: an Extension's own argument field may be named `env` or `deprecated`.
 */
export function formatDescription(
	documented: {
		readonly description?: string | undefined;
		readonly default?: DeclaredDefault;
		readonly choices?: ReadonlyArray<string> | undefined;
		readonly env?: FlagEnv | undefined;
		readonly deprecated?: string | undefined;
	},
	formatAnnotation: (annotation: string) => string = (annotation) => annotation,
): string {
	const { description, default: defaultValue, choices, env, deprecated } = documented;
	const parts = description ? [description] : [];
	if (deprecated !== undefined) {
		parts.push(formatAnnotation(`[deprecated: ${deprecated}]`));
	}
	if (env !== undefined) {
		parts.push(formatAnnotation(`[env: ${[env].flat().join(", ")}]`));
	}
	// An empty list is no value to show.
	if (defaultValue !== undefined && !(Array.isArray(defaultValue) && defaultValue.length === 0)) {
		parts.push(formatAnnotation(`[default: ${formatDefault(defaultValue)}]`));
	}
	if (choices?.length) {
		parts.push(formatAnnotation(`[choices: ${choices.join(", ")}]`));
	}
	return parts.join(" ");
}

/**
 * `text` as a Markdown code span, for a name that may hold backticks: fenced by one backtick more
 * than its longest run of them, and padded with a space on each side, which CommonMark strips, when
 * `text` starts or ends with a backtick or with spaces on both ends it would lose.
 */
export function markdownCodeSpan(text: string): string {
	const fence = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
	const pad = /^`|`$|^ .*[^ ].* $/s.test(text) ? " " : "";
	return fence + pad + text + pad + fence;
}

/**
 * A flag's spellings for Markdown, each a code span: `` `-o`, `--output <file>` ``. The value name
 * goes on the last spelling, and only when declared unlike the type, which a Markdown renderer
 * gives beside the spellings.
 */
export function markdownFlagSpellings(flag: DocumentationFlag): string {
	const value =
		flag.valueName === undefined || flag.valueName === flag.type ? "" : ` <${flag.valueName}>`;
	return flag.spellings
		.map((spelling, index, all) =>
			markdownCodeSpan(index === all.length - 1 ? spelling + value : spelling),
		)
		.join(", ");
}

/**
 * Presentation-ready view of one positional argument.
 *
 * Same data as {@link ArgSnapshot} but normalized for renderers: booleans are
 * always present (never `undefined`) and the display token is pre-formatted.
 */
export interface DocumentationArg {
	/** Argument name as defined, e.g. `"file"`. */
	readonly name: string;
	/**
	 * Pre-formatted usage token: `<name>` if required, `[name]` if optional,
	 * with `...` appended when variadic — e.g. `"<file>"`, `"[files...]"`.
	 * A `variadic: "afterDoubleDash"` argument reads `-- <name>...`, wrapped in
	 * `[…]` when optional — e.g. `"[-- <extra>...]"`.
	 */
	readonly token: string;
	/** Value type (`"string"`, `"number"`, …); `undefined` for schema-backed args. */
	readonly type?: ArgSnapshot["type"] | undefined;
	/** Human-readable description from the arg definition. */
	readonly description?: string | undefined;
	/** `true` when parsing fails if the argument is missing. */
	readonly required: boolean;
	/** How the argument collects its values into an array (see `ArgDef`'s `variadic`); `false` for one value. */
	readonly variadic: VariadicMode | false;
	/** Accepted values, e.g. `["json", "text"]`: declared `choices`, or its schema's string `enum`. */
	readonly choices?: ReadonlyArray<string> | undefined;
	/** Default value used when the argument is omitted, e.g. `3000`: declared, or its schema's. */
	readonly default?: unknown;
}

/**
 * Presentation-ready view of one flag.
 *
 * @example
 * For `{ output: { type: "string", short: "o", aliases: ["out"] } }`:
 * ```ts
 * {
 *   name: "output",
 *   spellings: ["-o", "--output", "--out"],
 *   short: "o",
 *   aliases: ["out"],
 *   negatable: false,
 *   type: "string",
 *   required: false,
 *   multiple: false,
 *   repeatable: false,
 * }
 * ```
 */
export interface DocumentationFlag {
	/** Canonical flag name (the key in the flags definition), e.g. `"output"`. */
	readonly name: string;
	/**
	 * The CLI spellings to document, with dashes, ordered short, one-dash forms of
	 * one-character names and aliases, canonical, aliases, then negations —
	 * e.g. `["-v", "-V", "--verbose", "--V", "--no-verbose", "--no-V"]`. Negations
	 * are listed only for a flag with `default: true`; `negatable: true` alone
	 * accepts them without listing them.
	 */
	readonly spellings: ReadonlyArray<string>;
	/** Single-character short alias without the dash, e.g. `"v"` for `-v`. */
	readonly short?: string | undefined;
	/** Additional long aliases without dashes, e.g. `["out"]` for `--out`. */
	readonly aliases: ReadonlyArray<string>;
	/** `true` for boolean flags that also accept `--no-<name>`: `default: true` or `negatable: true`. */
	readonly negatable: boolean;
	/** Value type, e.g. `"boolean"`, `"string"`, `"count"`; never `"exclusive"`, whose members are listed instead. */
	readonly type: Exclude<FlagSnapshot["type"], "exclusive">;
	/** Human-readable description from the flag definition. */
	readonly description?: string | undefined;
	/** `true` when parsing fails if the flag is not provided. */
	readonly required: boolean;
	/** `true` when the flag can repeat and collects values into an array. */
	readonly multiple: boolean;
	/**
	 * `true` when the flag can be given more than once: a `multiple` flag, or a `count` flag, which
	 * counts its occurrences. Read this, not `multiple`, to document repetition.
	 */
	readonly repeatable: boolean;
	/**
	 * The value's name to document, `"bytes"` in `--memory <bytes>`: the flag's `valueName`,
	 * else its type; absent for a flag that takes no value (`boolean`, `count`).
	 */
	readonly valueName?: string | undefined;
	/** Accepted values, e.g. `["debug", "info", "error"]`: declared `choices`, or its schema's string `enum`. */
	readonly choices?: ReadonlyArray<string> | undefined;
	/** Default value used when the flag is omitted, e.g. `false`: declared, or its schema's. */
	readonly default?: unknown;
	/** Declared environment variable names; never their values. */
	readonly env?: FlagSnapshot["env"] | undefined;
	/** Delimiter that splits a repeatable flag's string argv values and environment text into occurrences. */
	readonly delimiter?: string | undefined;
	/** Why the flag is deprecated, and what to use instead. */
	readonly deprecated?: string | undefined;
	/** The exclusive group (`type: "exclusive"`) this flag is a member of, by the group's name. */
	readonly group?: string | undefined;
	/** The `.group()` title the flag is listed under; absent for an ungrouped flag. */
	readonly heading?: string | undefined;
	/** `true` for a Context-owned or Extension flag, which help lists under "Global options". */
	readonly inherited: boolean;
}

/**
 * One renderer-colorable piece of a usage line. `custom` is the sole segment
 * when the author supplied `meta.usage`; generated usage lines are composed
 * of the other kinds so renderers can style parts without re-deriving the
 * assembly policy (when `<command>`/`[options]` appear, argument ordering).
 */
export type UsageSegment =
	| { readonly kind: "path"; readonly text: string }
	| { readonly kind: "command"; readonly text: "<command>" }
	| { readonly kind: "arg"; readonly text: string; readonly required: boolean }
	| { readonly kind: "exclusive"; readonly text: string; readonly required: boolean }
	| { readonly kind: "options"; readonly text: "[options]" }
	| { readonly kind: "custom"; readonly text: string };

/**
 * Presentation-neutral documentation model for one command (and, via
 * `children`, its visible subtree). Renderers (help, man pages, …) consume
 * this instead of re-deriving usage/spelling policy from raw definitions.
 */
export interface CommandDocumentation {
	/** Canonical command name, e.g. `"add"`. */
	readonly name: string;
	/** Full invocation path from the root CLI, e.g. `["mycli", "remote", "add"]`. */
	readonly path: ReadonlyArray<string>;
	/** Human-readable description from `meta.description`. */
	readonly description?: string | undefined;
	/** Alternative names that route to this command, e.g. `["i"]` for `install`. */
	readonly aliases: ReadonlyArray<string>;
	/** Why the command is deprecated, and what to use instead. */
	readonly deprecated?: string | undefined;
	/** The parent's `.group()` title this command is listed under; absent when ungrouped. */
	readonly heading?: string | undefined;
	/** Example command lines from `meta.examples`. */
	readonly examples: ReadonlyArray<string>;
	/**
	 * Plain usage line: `usageSegments` texts joined with spaces —
	 * e.g. `"mycli remote add <name> [url] [options]"`.
	 */
	readonly usage: string;
	/** Structured pieces of `usage` so renderers can color parts individually. */
	readonly usageSegments: ReadonlyArray<UsageSegment>;
	/** `true` when the command has its own action (not just a subcommand container). */
	readonly hasAction: boolean;
	/** Positional arguments in declaration order. */
	readonly args: ReadonlyArray<DocumentationArg>;
	/**
	 * Effective flags (Context-owned + local) in listing order: the command's own ungrouped
	 * flags, then each `.group()` heading's flags in code order, then the inherited ones, which
	 * keep definition order: flags owned by Extension-provided Contexts first, then the command
	 * path's own Context-owned flags, then Extension flags. An exclusive group's members stand
	 * in its place, each with its `group`. Hidden flags are left out.
	 */
	readonly flags: ReadonlyArray<DocumentationFlag>;
	/** Unfiltered command-authored and Extension-contributed documentation sections. */
	readonly sections: ReadonlyArray<CommandSection>;
	/**
	 * Visible children only, in listing order: each `.group()` heading's commands in code
	 * order, then the ungrouped ones. Hidden commands remain invocable but are not documentation.
	 * Documented on first read, which builds a lazily defined child; a renderer that lists
	 * children without documenting them reads {@link listedChildren} instead.
	 */
	readonly children: ReadonlyArray<CommandDocumentation>;
	/**
	 * The Command Snapshot this entry documents, for what documentation leaves out (e.g.
	 * `outputSchema`). Walk `children` and read each child's `snapshot` instead of looking it up
	 * by name. Not enumerable: `JSON.stringify`, a spread, or an enumerable deep comparison of
	 * an entry leaves it out, so observing documentation never reaches hidden commands or builds
	 * a lazy one.
	 */
	readonly snapshot: CommandSnapshot;
}

function argToken(arg: ArgSnapshot): string {
	// clap's `Arg::last` usage spelling: `[-- <ARG>...]`.
	if (arg.variadic === "afterDoubleDash") {
		const token = `-- <${arg.name}>...`;
		return arg.required ? token : `[${token}]`;
	}
	const name = arg.variadic ? `${arg.name}...` : arg.name;
	return arg.required ? `<${name}>` : `[${name}]`;
}

/** A schema-backed definition's string `enum`, of each item for a list. */
function schemaChoices(
	def: ArgSnapshot | FlagSnapshot,
	list: boolean | undefined,
): ReadonlyArray<string> | undefined {
	const value: unknown = list ? def.inputSchema?.items : def.inputSchema;
	if (typeof value !== "object" || value === null || !("enum" in value)) {
		return undefined;
	}
	const { enum: values } = value;
	return Array.isArray(values) && values.every((entry) => typeof entry === "string")
		? Object.freeze([...values])
		: undefined;
}

/** `.group()` titles by member name, and the titles in code order of first use. */
function groupTitles(command: CommandSnapshot, kind: "commands" | "flags") {
	const titles = new Map<string, string>();
	for (const group of command.groups ?? []) {
		const names =
			kind === "commands" ? "commands" in group && group.commands : "flags" in group && group.flags;
		for (const name of names || []) {
			titles.set(name, group.title);
		}
	}
	const order = [...new Set(titles.values())];
	return {
		headingOf: (name: string) => titles.get(name),
		rank: (heading: string) => order.indexOf(heading),
	};
}

function documentationFlags(
	flags: CommandSnapshot["flags"],
	headingOf: (name: string) => string | undefined,
	group?: { readonly name: string; readonly inherited: boolean },
): ReadonlyArray<DocumentationFlag> {
	return Object.entries(flags).flatMap(([name, def]): Array<DocumentationFlag> => {
		if (def.hidden === true) {
			return [];
		}
		if (def.type === "exclusive") {
			const heading = headingOf(name);
			return [
				...documentationFlags(def.flags ?? {}, () => heading, {
					name,
					inherited: def.inherited === true,
				}),
			];
		}
		const long = [name, ...(def.aliases ?? [])];
		const flag: DocumentationFlag = Object.freeze({
			name,
			spellings: Object.freeze([
				...(def.short ? [`-${def.short}`] : []),
				...long.flatMap((spelling) => (Array.from(spelling).length === 1 ? [`-${spelling}`] : [])),
				...long.map((spelling) => `--${spelling}`),
				...(def.negatable && def.default === true
					? long.map((spelling) => `--no-${spelling}`)
					: []),
			]),
			short: def.short,
			aliases: Object.freeze([...(def.aliases ?? [])]),
			negatable: def.negatable,
			type: def.type,
			description: def.description,
			required: def.required === true,
			multiple: def.multiple === true,
			repeatable: def.multiple === true || def.type === "count",
			valueName:
				def.type === "boolean" || def.type === "count" ? undefined : (def.valueName ?? def.type),
			choices: def.choices ?? schemaChoices(def, def.multiple),
			default: def.default !== undefined ? def.default : def.inputSchema?.default,
			env: def.env,
			delimiter: def.delimiter,
			deprecated: def.deprecated,
			group: group?.name,
			heading: headingOf(name),
			inherited: group?.inherited ?? def.inherited === true,
		});
		return [flag];
	});
}

/** Each exclusive group's usage token, `(--org-id <string> | --all)`, or `[…]` when optional. */
function exclusiveSegments(
	flags: CommandSnapshot["flags"],
	documented: ReadonlyArray<DocumentationFlag>,
): Array<UsageSegment> {
	return Object.entries(flags).flatMap(([name, def]): Array<UsageSegment> => {
		const members = documented.filter((flag) => flag.group === name);
		if (members.length === 0) {
			return [];
		}
		const text = members
			.map(({ name: member, valueName }) =>
				valueName === undefined ? `--${member}` : `--${member} <${valueName}>`,
			)
			.join(" | ");
		const required = def.required === true;
		return [{ kind: "exclusive", text: required ? `(${text})` : `[${text}]`, required }];
	});
}

/**
 * The children `command` lists, for display: each listed child's name, `meta` and `.group()`
 * heading, in listing order: each heading's commands in code order, then the ungrouped ones.
 * Reads nothing from a child but its `meta`, so it never builds a lazily defined one.
 */
export function listedChildren(command: CommandSnapshot): ReadonlyArray<{
	readonly name: string;
	readonly meta: CommandSnapshot["meta"];
	readonly heading?: string | undefined;
}> {
	const { headingOf, rank } = groupTitles(command, "commands");
	const childRank = (heading: string | undefined) =>
		heading === undefined ? Infinity : rank(heading);
	const listed = [];
	for (const [name, child] of Object.entries(command.subCommands)) {
		if (isListed(child)) {
			listed.push({ name, meta: child.meta, heading: headingOf(name) });
		}
	}
	// `toSorted` is stable, and ungrouped entries compare equal (`Infinity - Infinity` is NaN, read as 0).
	return listed.toSorted((a, b) => childRank(a.heading) - childRank(b.heading));
}

/** Build the presentation-neutral documentation model for a full command tree. */
export function buildCommandDocumentation(
	command: CommandSnapshot,
	path: ReadonlyArray<string> = [command.meta.name],
): CommandDocumentation {
	return documentCommand(command, path, undefined);
}

type WalkedCommandDocumentation = {
	readonly command: CommandDocumentation;
	readonly parent: CommandDocumentation | undefined;
};

/**
 * `root` and every command documented under it, each with its parent (`undefined` for `root`),
 * depth first in listing order: a command, then its children's subtrees. Lazy: a command's
 * children are documented when the walk reaches them.
 */
export function walkCommandDocumentation(
	root: CommandDocumentation,
): Generator<WalkedCommandDocumentation> {
	function* walk(
		command: CommandDocumentation,
		parent: CommandDocumentation | undefined,
	): Generator<WalkedCommandDocumentation> {
		yield { command, parent };
		for (const child of command.children) {
			yield* walk(child, command);
		}
	}
	return walk(root, undefined);
}

/**
 * The flags every one of `commands` inherits with one definition, in the first command's order:
 * what a renderer can document once for all of them. Fewer than two commands share nothing:
 * there is no repetition to remove. Two Contexts may each own a flag of one name, so the name
 * is not enough, nor is how a renderer prints it: a `string` and a `url` flag, or two
 * delimiters, can print alike. A member of an exclusive group is shared only with its whole
 * group, which holds its `required` and the members it excludes.
 */
export function sharedInheritedFlags(
	commands: ReadonlyArray<CommandDocumentation>,
): Array<DocumentationFlag> {
	const [first, ...rest] = commands;
	if (!first || rest.length === 0) {
		return [];
	}
	const { isDeepStrictEqual } = process.getBuiltinModule("node:util");
	// What documentation says of the flag, and the definition it was read from.
	const definition = (command: CommandDocumentation, flag: DocumentationFlag) => [
		flag,
		command.snapshot.flags[flag.group ?? flag.name],
	];
	return first.flags.filter(
		(flag) =>
			flag.inherited &&
			rest.every((command) =>
				command.flags.some(
					(other) =>
						other.name === flag.name &&
						isDeepStrictEqual(definition(command, other), definition(first, flag)),
				),
			),
	);
}

const NONE: ReadonlyArray<never> = Object.freeze([]);

/** Whether `command` lists a child, reading its children only up to the first listed one. */
function hasListedChild(command: CommandSnapshot): boolean {
	for (const name in command.subCommands) {
		const child = command.subCommands[name];
		if (child && isListed(child)) {
			return true;
		}
	}
	return false;
}

function documentCommand(
	command: CommandSnapshot,
	path: ReadonlyArray<string>,
	heading: string | undefined,
): CommandDocumentation {
	// Metadata only, as a leaf is in an app without a recursive flag such as `--help`: the same
	// entry without the per-part work, about a fifth of documenting 200 such leaves.
	if (
		command.args.length === 0 &&
		!command.meta.usage &&
		Object.keys(command.flags).length === 0 &&
		Object.keys(command.subCommands).length === 0
	) {
		const text = path.join(" ");
		return documentationEntry(
			command,
			path,
			heading,
			[{ kind: "path", text }],
			NONE,
			NONE,
			() => NONE,
		);
	}
	const args = command.args.map((arg) =>
		Object.freeze({
			...arg,
			token: argToken(arg),
			required: arg.required === true,
			variadic: arg.variadic ?? false,
			choices: arg.choices ?? schemaChoices(arg, Boolean(arg.variadic)),
			default: arg.default !== undefined ? arg.default : arg.inputSchema?.default,
		}),
	);
	// Options cannot follow `--`, nor any positional of a command with a passthrough argument,
	// so `[options]` goes before them.
	const lastVariadic = args.at(-1)?.variadic;
	const afterOptions =
		lastVariadic === "passthrough"
			? args
			: lastVariadic === "afterDoubleDash"
				? args.slice(-1)
				: [];
	const beforeOptions = args.slice(0, args.length - afterOptions.length);
	const argSegments = (list: typeof args) =>
		list.map((arg) => ({ kind: "arg", text: arg.token, required: arg.required }) as const);
	const flagGroups = groupTitles(command, "flags");
	const flagRank = (flag: DocumentationFlag) =>
		flag.inherited ? Infinity : flag.heading === undefined ? -1 : flagGroups.rank(flag.heading);
	const flags = documentationFlags(command.flags, flagGroups.headingOf).toSorted(
		(a, b) => flagRank(a) - flagRank(b),
	);
	const usageSegments: Array<UsageSegment> = command.meta.usage
		? [{ kind: "custom", text: command.meta.usage }]
		: [
				{ kind: "path", text: path.join(" ") },
				...(!command.hasAction && hasListedChild(command)
					? [{ kind: "command", text: "<command>" } as const]
					: []),
				...argSegments(beforeOptions),
				...exclusiveSegments(command.flags, flags),
				...(flags.some((flag) => flag.group === undefined)
					? [{ kind: "options", text: "[options]" } as const]
					: []),
				...argSegments(afterOptions),
			];
	// Documenting a child reads more than its metadata, which builds a lazily defined one.
	const children = () =>
		listedChildren(command).flatMap(({ name, heading: childHeading }) => {
			const child = command.subCommands[name];
			return child ? [documentCommand(child, [...path, name], childHeading)] : [];
		});
	return documentationEntry(command, path, heading, usageSegments, args, flags, children);
}

function documentationEntry(
	command: CommandSnapshot,
	path: ReadonlyArray<string>,
	heading: string | undefined,
	usageSegments: ReadonlyArray<UsageSegment>,
	args: ReadonlyArray<DocumentationArg>,
	flags: ReadonlyArray<DocumentationFlag>,
	documentChildren: () => ReadonlyArray<CommandDocumentation>,
): CommandDocumentation {
	let children: ReadonlyArray<CommandDocumentation> | undefined;
	const entry: CommandDocumentation = {
		name: command.meta.name,
		path: Object.freeze([...path]),
		description: command.meta.description,
		aliases: Object.freeze([...(command.meta.aliases ?? [])]),
		deprecated: command.meta.deprecated,
		heading,
		examples: Object.freeze([...(command.meta.examples ?? [])]),
		usage: usageSegments.map((segment) => segment.text).join(" "),
		usageSegments: Object.freeze(usageSegments.map((segment) => Object.freeze(segment))),
		hasAction: command.hasAction,
		args: Object.freeze(args),
		flags: Object.freeze(flags),
		sections: Object.freeze([...(command.meta.sections ?? [])]),
		get children() {
			return (children ??= Object.freeze(documentChildren()));
		},
		snapshot: command,
	};
	Object.defineProperty(entry, "snapshot", { enumerable: false });
	return Object.freeze(entry);
}
