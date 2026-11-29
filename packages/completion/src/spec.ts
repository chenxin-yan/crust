/**
 * Internal data shape produced by the completion-extension walker.
 *
 * The walker projects Core's `CommandDocumentation` model (from
 * `@crustjs/core/tooling`) down to a small, serialisable description of
 * every visible command, flag, and positional argument. Per-shell template
 * renderers (`bash.ts`, `zsh.ts`, `fish.ts`) consume this spec — they never
 * touch the documentation model directly. This decoupling keeps the
 * templates pure functions that are easy to snapshot-test.
 *
 * The spec intentionally **excludes** anything a generated shell script
 * cannot use:
 *
 * - Subcommands marked `meta.hidden === true` are absent, because
 *   `buildCommandDocumentation` lists only visible children (the same
 *   listing contract the help renderer follows).
 * - Boolean flags surface with `takesValue: false` so templates know not to
 *   offer value candidates after them.
 * - A `complete` function becomes the address that calls it back (`complete`);
 *   the function itself stays in the snapshot, where `__complete` reads it.
 * - Description strings have ANSI escape sequences stripped — completion
 *   scripts run in a wide variety of terminals (and inside `bash -n` /
 *   `zsh -n` / `fish -n` parsers) where embedded SGR codes are noise at
 *   best and a syntax hazard at worst.
 *
 * The shape is **internal to `@crustjs/completion`**: it is not exported from
 * the package entrypoint and may change across patch releases.
 */

import type { VariadicMode } from "@crustjs/core";

/** Fields shared by every named flag attached to a command. */
interface CompletionFlagBase {
	/**
	 * The canonical long name with **no** leading dashes — the same key as
	 * `DocumentationFlag.name`. zsh uses it as the value prompt.
	 */
	name: string;
	/**
	 * Every accepted spelling with dashes, copied from
	 * `DocumentationFlag.spellings`: single-dash forms, `--` names and
	 * aliases, then `--no-` negations. Core reserves the `no-` prefix for
	 * negation, so templates tell negations apart by it.
	 */
	spellings: ReadonlyArray<string>;
	/** Human-readable description, ANSI-stripped, ready to embed verbatim. */
	description?: string;
	/**
	 * `true` when the flag is repeatable (`multiple: true` in `FlagDef`).
	 * Templates use this to relax mutual-exclusion or de-dup logic where
	 * each shell supports it.
	 */
	multiple?: true;
	/**
	 * Set when the definition has a `complete` function: the address the generated script
	 * passes to `__complete`, the canonical command path from the root then `--<name>` or
	 * the argument's name, joined with spaces. Its values replace `choices` and file completion.
	 */
	complete?: string;
}

export type StringCompletion =
	| { choices: ReadonlyArray<string>; valueCompletion?: never }
	| { choices?: never; valueCompletion: "files" | "none" }
	| { choices?: never; valueCompletion?: never };

/** Description of a single named flag attached to a command. */
export type CompletionFlag = CompletionFlagBase &
	(
		| {
				type: "boolean";
				takesValue: false;
				choices?: never;
				valueCompletion?: never;
		  }
		| {
				type: "number";
				takesValue: true;
				choices?: never;
				valueCompletion?: never;
		  }
		| ({ type: "string"; takesValue: true } & StringCompletion)
	);

/** Fields shared by every positional argument attached to a command. */
interface CompletionArgBase {
	/** Argument name (used as the key in the parsed result and in help). */
	name: string;
	/** Human-readable description, ANSI-stripped. */
	description?: string;
	/** `true` when the argument is required (per `ArgDef.required`). */
	required: boolean;
	/**
	 * How the argument collects values (per `ArgDef.variadic`); `false` for one
	 * value. Templates keep offering a variadic's candidates beyond its slot;
	 * an `"afterDoubleDash"` one's only after `--`, and the other arguments' only
	 * before; with a `"passthrough"` one, no flags after the first positional.
	 */
	variadic: VariadicMode | false;
	/**
	 * Set when the definition has a `complete` function: the address the generated script
	 * passes to `__complete`, the canonical command path from the root then `--<name>` or
	 * the argument's name, joined with spaces. Its values replace `choices` and file completion.
	 */
	complete?: string;
}

/** Description of a single positional argument attached to a command. */
export type CompletionArg = CompletionArgBase &
	(
		| {
				type: "number" | "boolean";
				choices?: never;
				valueCompletion?: never;
		  }
		| ({ type: "string" } & StringCompletion)
	);

/** Description of a single command node — recursive via `subCommands`. */
export interface CompletionCommand {
	/**
	 * The canonical command name. The router records canonical names in
	 * `commandPath` regardless of which alias the user typed, so
	 * the spec keeps the canonical name as the source of truth and exposes
	 * any alternative spellings via `aliases`.
	 */
	name: string;
	/**
	 * Additional sibling-level alternatives for `name`, surfaced from
	 * `CommandMeta.aliases`. When present, templates emit alias
	 * spellings as completion candidates that resolve to the same node, so
	 * users can tab-complete any alias.
	 */
	aliases?: ReadonlyArray<string>;
	/** Human-readable description, ANSI-stripped. */
	description?: string;
	/**
	 * Flags visible on this command. `CommandDocumentation.flags` already
	 * includes the Context-owned flags this command parses and its local flags,
	 * matching what the parser actually accepts at this level.
	 */
	flags: ReadonlyArray<CompletionFlag>;
	/** Positional arguments declared on this command. */
	args: ReadonlyArray<CompletionArg>;
	/**
	 * Visible subcommands. Nodes whose `meta.hidden === true` are omitted
	 * here (recursively); routing still resolves them by direct name, but
	 * shell completion never offers them as candidates.
	 */
	subCommands: ReadonlyArray<CompletionCommand>;
}

/** `true` when an argument or flag in the tree has a `complete` function. */
export function hasComplete(node: CompletionCommand): boolean {
	return (
		[...node.flags, ...node.args].some((def) => def.complete !== undefined) ||
		node.subCommands.some(hasComplete)
	);
}
