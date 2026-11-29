import { fishSingleQuote, toShellIdent } from "../escape.ts";
import type { CompletionCommand } from "../spec.ts";

/**
 * Static fish completion script renderer.
 *
 * Strategy: emit declarative `complete -c <bin>` rules — one per
 * subcommand candidate, one per flag of every reachable command. Fish
 * accumulates rules into an in-memory table at `source` time and consults
 * them on every TAB; there's no entry-point function and no shell state to
 * manage, and the only subprocess is `<bin> __complete` for a `complete`
 * function's values.
 *
 * **Subcommand routing.** We emit a single routing helper per script —
 * `__<ident>_path_at_arg` — that walks `commandline -opc` left-to-right,
 * skips flags (plus the separate value of a flag that takes one at the
 * current routing depth, decided by `__<ident>_takes_value`), and verifies that
 * each consumed positional matches the expected canonical-or-alias set
 * for its depth in order. After `--` nothing routes and every token is a
 * positional, as in Core; fish itself stops offering options there. This replaces the stock
 * `__fish_seen_subcommand_from` chain (which is order-insensitive and
 * misroutes when the same name appears at different depths).
 */

/** Build the space-joined spelling list for a command (canonical + aliases). */
function spellingsOf(node: CompletionCommand): string {
	const all: Array<string> = [node.name, ...(node.aliases ?? [])];
	return all.join(" ");
}

/** Build the space-joined "block" list — direct children of `node`. */
function childSpellings(node: CompletionCommand): string {
	const out: Array<string> = [];
	for (const sub of node.subCommands) {
		out.push(sub.name);
		if (sub.aliases !== undefined) {
			out.push(...sub.aliases);
		}
	}
	return out.join(" ");
}

interface RuleParts {
	condition?: string;
	short?: string;
	long?: string;
	arguments?: string;
	description?: string;
	exclusive?: boolean;
	requireParameter?: boolean;
	noFiles?: boolean;
}

/**
 * Render a single `complete -c <bin> ...` rule line.
 *
 * `binName` was validated upstream via `assertSafeBinName`, but we still
 * single-quote it as defence-in-depth so the line works even if a future
 * caller bypasses validation.
 */
function renderRule(binName: string, parts: RuleParts): string {
	const segments: Array<string> = [`complete -c ${fishSingleQuote(binName)}`];
	if (parts.condition !== undefined) {
		// The condition is fish code (one or more `; and` clauses); it is
		// constructed in this file and only references our own helper plus
		// validated identifiers, so we wrap it in single quotes so fish
		// passes it as a single `-n` argument.
		segments.push(`-n ${fishSingleQuote(parts.condition)}`);
	}
	if (parts.exclusive) {
		segments.push("-x");
	} else if (parts.requireParameter) {
		segments.push("-r");
	} else if (parts.noFiles) {
		segments.push("-f");
	}
	if (parts.short !== undefined) {
		segments.push(`-s ${fishSingleQuote(parts.short)}`);
	}
	if (parts.long !== undefined) {
		segments.push(`-l ${fishSingleQuote(parts.long)}`);
	}
	if (parts.arguments !== undefined) {
		// `-a` takes a single shell-token that fish later re-tokenises into
		// candidates. Embedding a multi-value list inside one shell-token
		// requires double-escaping (single-quote nesting + fish's later
		// re-tokenisation of the unwrapped string) which is fragile when
		// candidates contain whitespace or quotes. We therefore emit
		// **one rule per candidate** — each call passes a single
		// fish-quoted shell-token via `arguments`. Fish accumulates rules
		// with identical subjects/conditions into one candidate set.
		segments.push(`-a ${parts.arguments}`);
	}
	if (parts.description !== undefined) {
		segments.push(`-d ${fishSingleQuote(parts.description)}`);
	}
	return segments.join(" ");
}

/**
 * The fish command substitution that prints a `complete` function's values for `word`
 * (fish code). Fish drops an empty substitution, so `__complete` reads a missing word as
 * empty; the call's errors stay off the terminal. The address holds validated names
 * joined with spaces, so double quotes keep it one word.
 */
function completeCall(binName: string, address: string, word: string): string {
	return `(command ${fishSingleQuote(binName)} __complete -- "${address}" ${word} 2>/dev/null)`;
}

/**
 * Build the `-n` path and positional-argument predicate.
 *
 * Calls `__<ident>_path_at_arg <spellings...> <pos_spec> <block>` where
 * `pos_spec` is either `<N>` (exact: completion fires when exactly N
 * positionals have been consumed past the path) or `*<N>` (fires when
 * N-or-more positionals have been consumed). A leading `<` counts only
 * positionals before `--` and fails after it; a leading `>` counts only
 * those after `--` and fails before it (an `"afterDoubleDash"` argument).
 */
function posPredicate(
	ident: string,
	path: ReadonlyArray<CompletionCommand>,
	leaf: CompletionCommand,
	posSpec: string,
): string {
	const args: Array<string> = [];
	for (const node of path) {
		args.push(fishSingleQuote(spellingsOf(node)));
	}
	args.push(fishSingleQuote(posSpec), fishSingleQuote(childSpellings(leaf)));
	return `__${ident}_path_at_arg ${args.join(" ")}`;
}

/**
 * Recursively walk the command tree and emit:
 *   1. one subcommand-listing rule per child of the current node, gated
 *      on the path predicate — these surface child names + aliases with
 *      descriptions in the completion menu;
 *   2. one rule per flag of the current node;
 *   3. per-slot rules for positional args that declare choices or path
 *      completion, gated on {@link posPredicate}.
 */
function emitRules(
	binName: string,
	ident: string,
	path: ReadonlyArray<CompletionCommand>,
	current: CompletionCommand,
	out: Array<string>,
): void {
	const condition = posPredicate(ident, path, current, "*0");
	// Core routes nothing after `--`.
	const subcommandCondition = posPredicate(ident, path, current, "<*0");
	const lastVariadic = current.args.at(-1)?.variadic;
	const split = lastVariadic === "afterDoubleDash";
	// A `"passthrough"` argument keeps every word from the first positional on, flags included.
	const flagCondition =
		lastVariadic === "passthrough" ? posPredicate(ident, path, current, "<0") : condition;

	// Subcommand rules: emit one rule per spelling so each can carry its
	// own description in the menu. fishSingleQuote is applied via the
	// `arguments` pre-tokenisation path.
	for (const sub of current.subCommands) {
		const desc = sub.description ?? "";
		const spellings: Array<string> = [sub.name, ...(sub.aliases ?? [])];
		for (const spelling of spellings) {
			out.push(
				renderRule(binName, {
					condition: subcommandCondition,
					arguments: fishSingleQuote(spelling),
					description: desc,
					noFiles: true,
				}),
			);
		}
	}

	/**
	 * Emit choice values as a separate rule per candidate. See the note
	 * on {@link renderRule}'s `arguments` handling for why we don't
	 * pack them into one space-joined list.
	 */
	const emitChoiceFlag = (rule: RuleParts, choices: ReadonlyArray<string>): void => {
		for (const choice of choices) {
			out.push(
				renderRule(binName, {
					...rule,
					exclusive: true,
					arguments: fishSingleQuote(choice),
				}),
			);
		}
	};

	// Flag rules.
	for (const flag of current.flags) {
		const desc = flag.description ?? "";

		// Emit a single value-taking rule for `flag`. Branches:
		//   - a `complete` function         → `<bin> __complete`'s lines
		//   - choices                       → one rule per literal candidate
		//   - valueCompletion === "files"   → require parameter + `(__fish_complete_path)`
		//   - otherwise (url/json/free-form) → require parameter only; the
		//                                      script's leading `complete -c <bin> -f`
		//                                      keeps file completion off
		const emitValueRule = (rule: RuleParts) => {
			if (flag.complete !== undefined) {
				// The current token of `--name=value` holds the flag too.
				const word = "(commandline -ct | string replace -r -- '^--[^=]*=' '')";
				out.push(
					renderRule(binName, {
						...rule,
						exclusive: true,
						arguments: fishSingleQuote(completeCall(binName, flag.complete, word)),
					}),
				);
				return;
			}
			if (flag.choices !== undefined) {
				emitChoiceFlag(rule, flag.choices);
				return;
			}
			if (flag.valueCompletion === "files") {
				out.push(
					renderRule(binName, {
						...rule,
						requireParameter: true,
						arguments: fishSingleQuote("(__fish_complete_path)"),
					}),
				);
				return;
			}
			out.push(renderRule(binName, { ...rule, requireParameter: true }));
		};

		for (const spelling of flag.spellings) {
			if (spelling.startsWith("--no-")) {
				out.push(
					renderRule(binName, {
						condition: flagCondition,
						long: spelling.slice(2),
						description: `disable: ${desc}`.trim(),
					}),
				);
				continue;
			}
			const rule: RuleParts = spelling.startsWith("--")
				? { condition: flagCondition, long: spelling.slice(2), description: desc }
				: { condition: flagCondition, short: spelling.slice(1), description: desc };
			if (flag.takesValue) {
				emitValueRule(rule);
			} else {
				out.push(renderRule(binName, rule));
			}
		}
	}

	// Positional arg choices: emit one rule per (slot, choice value)
	// gated on the per-slot predicate `__<ident>_path_at_arg`. Fixed
	// slots fire only when the user is filling that exact slot; a
	// variadic-with-choices arg fires for every slot from its declared
	// index onwards (`*<N>` spec).
	//
	// Path positionals get one `(__fish_complete_path)` rule per slot.
	// url/json positionals need no rule: the script's leading
	// `complete -c <bin> -f` already keeps file completion off, so the
	// suppression is implicit.
	current.args.forEach((arg, idx) => {
		// With an `"afterDoubleDash"` argument, `--` splits the slots: it reads only
		// tokens after `--`, the others only tokens before.
		const posSpec =
			arg.variadic === "afterDoubleDash"
				? ">*0"
				: `${split ? "<" : lastVariadic === "passthrough" ? "=" : ""}${arg.variadic ? "*" : ""}${idx}`;
		if (arg.complete !== undefined) {
			out.push(
				renderRule(binName, {
					condition: posPredicate(ident, path, current, posSpec),
					arguments: fishSingleQuote(completeCall(binName, arg.complete, "(commandline -ct)")),
					description: arg.description ?? "",
					noFiles: true,
				}),
			);
			return;
		}
		if (arg.choices !== undefined) {
			const posCondition = posPredicate(ident, path, current, posSpec);
			for (const choice of arg.choices) {
				out.push(
					renderRule(binName, {
						condition: posCondition,
						arguments: fishSingleQuote(choice),
						description: arg.description ?? "",
						noFiles: true,
					}),
				);
			}
			return;
		}
		if (arg.valueCompletion === "files") {
			const posCondition = posPredicate(ident, path, current, posSpec);
			out.push(
				renderRule(binName, {
					condition: posCondition,
					arguments: fishSingleQuote("(__fish_complete_path)"),
					description: arg.description ?? "",
				}),
			);
		}
	});

	// Recurse.
	for (const sub of current.subCommands) {
		emitRules(binName, ident, [...path, sub], sub, out);
	}
}

/**
 * Emit the flag-scope helpers used by routing:
 *
 * - `__<ident>_flags <value|bool> <canonical path...>` prints that command's
 *   value-taking spellings or boolean single-dash spellings.
 * - `__<ident>_takes_value <token> <canonical path...>` succeeds when `token`
 *   consumes the next argv token at that command, like Core's
 *   `matchKnownFlagToken`: `--name`/`-s` of a value flag, or a short bundle
 *   of known booleans ending in a value short (`-qs`). `--name=value`,
 *   `-svalue` and bundles with an unknown character consume nothing.
 */
function emitFlagScopeHelpers(ident: string, spec: CompletionCommand): Array<string> {
	const lines: Array<string> = [`function __${ident}_flags`];
	let branch = "if";
	const emitBranch = (key: ReadonlyArray<string>, spellings: ReadonlyArray<string>): void => {
		if (spellings.length === 0) {
			return;
		}
		lines.push(
			`\t${branch} test "$argv" = ${fishSingleQuote(key.join(" "))}`,
			`\t\tprintf '%s\\n' ${spellings.map(fishSingleQuote).join(" ")}`,
		);
		branch = "else if";
	};
	const visit = (node: CompletionCommand, route: ReadonlyArray<string>): void => {
		emitBranch(
			["value", ...route],
			node.flags.flatMap((flag) => (flag.takesValue ? flag.spellings : [])),
		);
		emitBranch(
			["bool", ...route],
			// Core matches bundle characters against every spelling, so
			// one-character canonical names and aliases count as shorts.
			node.flags.flatMap((flag) =>
				flag.takesValue ? [] : flag.spellings.filter((spelling) => !spelling.startsWith("--")),
			),
		);
		for (const sub of node.subCommands) {
			visit(sub, [...route, sub.name]);
		}
	};
	visit(spec, []);
	if (branch !== "if") {
		lines.push("\tend");
	}
	lines.push(
		"end",
		"",
		`function __${ident}_takes_value`,
		"\tset -l t $argv[1]",
		"\tset -e argv[1]",
		`\tset -l value_flags (__${ident}_flags value $argv)`,
		"\tcontains -- $t $value_flags; and return 0",
		"\tstring match -q -- '--*' $t; and return 1",
		`\tset -l bool_shorts (__${ident}_flags bool $argv)`,
		"\tset -l chars (string split '' -- (string sub --start 2 -- $t))",
		"\tset -l k 0",
		"\tfor c in $chars",
		"\t\tset k (math $k + 1)",
		"\t\tif contains -- -$c $value_flags",
		"\t\t\ttest $k -eq (count $chars)",
		"\t\t\treturn",
		"\t\tend",
		"\t\tcontains -- -$c $bool_shorts; or return 1",
		"\tend",
		"\treturn 1",
		"end",
	);
	return lines;
}

/**
 * Emit the per-script `__<ident>_path_at_arg` helper. It takes a
 * `pos_spec` argument before the block list. `pos_spec` is `<N>` (fires
 * when exactly N positionals have
 * been consumed past the path — the cursor is filling slot N) or
 * `*<N>` (variadic; fires when N-or-more positionals have been
 * consumed, used for variadic-with-choices args and path matching).
 * Tokens after `--` count as positionals; a `<` prefix rejects the line
 * once `--` was seen, a `>` prefix requires `--` and counts only the
 * tokens after it, and a `=` prefix (a `"passthrough"` argument's command)
 * counts every token from the first positional on, flags and `--` included.
 */
function emitPosHelper(ident: string): Array<string> {
	const fn = `__${ident}_path_at_arg`;
	const lines: Array<string> = [];
	lines.push(
		`function ${fn}`,
		"\tset -l total_argv (count $argv)",
		'\tset -l block (string split " " -- $argv[$total_argv])',
		"\tset -l pos_spec $argv[(math $total_argv - 1)]",
		"\tset -l n (math $total_argv - 2)",
		"\tset -l mode",
		"\tif string match -qr -- '^[<>=]' $pos_spec",
		"\t\tset mode (string sub --length 1 -- $pos_spec)",
		"\t\tset pos_spec (string sub --start 2 -- $pos_spec)",
		"\tend",
		"\tset -l variadic 0",
		"\tset -l target $pos_spec",
		"\tif string match -q -- '\\**' $pos_spec",
		"\t\tset variadic 1",
		"\t\tset target (string sub --start 2 -- $pos_spec)",
		"\tend",
		"\tset -l tokens (commandline -opc)",
		"\tset -l total (count $tokens)",
		"\tset -l j 2",
		"\tset -l consumed 0",
		"\tset -l after 0",
		"\tset -l end_of_options 0",
		// Canonical names of the path consumed so far select the flag scope,
		// mirroring Core routing, which consumes known flags per depth.
		// `forwarded` holds value-consuming flag tokens seen before the next
		// path element; Core descends only when that child consumes them too.
		"\tset -l route",
		"\tset -l forwarded",
		"\twhile test $j -le $total",
		"\t\tset -l t $tokens[$j]",
		'\t\tif test "$mode" = "="; and test $consumed -gt $n',
		"\t\t\tset consumed (math $consumed + 1)",
		"\t\t\tset j (math $j + 1)",
		"\t\t\tcontinue",
		"\t\tend",
		// After `--` nothing routes: a path still incomplete never matches.
		"\t\tif test $end_of_options -eq 1",
		"\t\t\ttest $consumed -lt $n; and return 1",
		"\t\t\tset after (math $after + 1)",
		"\t\t\tset j (math $j + 1)",
		"\t\t\tcontinue",
		"\t\tend",
		'\t\tif test "$t" = "--"',
		"\t\t\tset end_of_options 1",
		"\t\t\tset j (math $j + 1)",
		"\t\t\tcontinue",
		"\t\tend",
		// A lone `-` (stdin) is a positional.
		"\t\tif string match -qr -- '^-.' $t",
		"\t\t\tset -l skip 1",
		`\t\t\tif __${ident}_takes_value $t $route`,
		"\t\t\t\tset skip 2",
		"\t\t\t\tset -a forwarded $t",
		"\t\t\tend",
		"\t\t\tset j (math $j + $skip)",
		"\t\t\tcontinue",
		"\t\tend",
		"\t\tif test $consumed -lt $n",
		'\t\t\tset -l alts (string split " " -- $argv[(math $consumed + 1)])',
		"\t\t\tif not contains -- $t $alts",
		"\t\t\t\treturn 1",
		"\t\t\tend",
		"\t\t\tset consumed (math $consumed + 1)",
		"\t\t\tset -a route $alts[1]",
		"\t\t\tfor f in $forwarded",
		`\t\t\t\t__${ident}_takes_value $f $route; or return 1`,
		"\t\t\tend",
		"\t\telse",
		"\t\t\tif contains -- $t $block",
		"\t\t\t\treturn 1",
		"\t\t\tend",
		"\t\t\tset consumed (math $consumed + 1)",
		"\t\tend",
		"\t\tset j (math $j + 1)",
		"\tend",
		"\ttest $consumed -lt $n; and return 1",
		"\tset -l beyond (math $consumed - $n + $after)",
		'\tif test "$mode" = "<"',
		"\t\ttest $end_of_options -eq 1; and return 1",
		'\telse if test "$mode" = ">"',
		"\t\ttest $end_of_options -eq 0; and return 1",
		"\t\tset beyond $after",
		"\tend",
		"\tif test $variadic -eq 1",
		"\t\ttest $beyond -ge $target",
		"\telse",
		"\t\ttest $beyond -eq $target",
		"\tend",
		"end",
	);
	return lines;
}

/**
 * Render a self-contained fish completion script for the given spec.
 *
 * The script is safe to drop into `~/.config/fish/completions/<bin>.fish`
 * (auto-loaded the first time the user types `<bin>`) AND safe to source
 * inline via `mycli completion fish | source` — both paths just register
 * `complete` rules.
 *
 * @param spec     Walker output.
 * @param binName  User-facing binary name; validated upstream.
 * @param version  Free-form version string for the header comment.
 * @param command  Completion subcommand name for the header's regenerate hint.
 */
export function renderFish(
	spec: CompletionCommand,
	binName: string,
	version: string,
	command = "completion",
): string {
	const ident = toShellIdent(binName);
	const lines: Array<string> = [];

	lines.push(
		`# completion script for ${binName} v${version} — regenerate with: ${binName} ${command} fish`,
		"",

		// Emit the path-resolution helpers before any rules reference them.
		...emitFlagScopeHelpers(ident, spec),
		...emitPosHelper(ident),
		"",

		// Disable file completion globally for the command. Path flags and
		// positionals opt back in with `(__fish_complete_path)` candidates;
		// enum flags use `-x` to stay file-less.
		`complete -c ${fishSingleQuote(binName)} -f`,
		"",
	);

	const rules: Array<string> = [];
	emitRules(binName, ident, [], spec, rules);
	lines.push(...rules);

	return `${lines.join("\n")}\n`;
}
