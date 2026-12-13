import { bashCompgenWord, bashDoubleQuoteInner, bashSingleQuote, toShellIdent } from "../escape.ts";
import { booleanShorts, hasComplete } from "../spec.ts";
import type { CompletionArg, CompletionCommand } from "../spec.ts";

function subcmdWordlist(node: CompletionCommand): string {
	// compgen splits the list, so only validated names can appear here.
	const words: Array<string> = [];
	for (const sub of node.subCommands) {
		words.push(sub.name);
		if (sub.aliases !== undefined) {
			for (const alias of sub.aliases) {
				words.push(alias);
			}
		}
	}
	return words.join(" ");
}

/**
 * Render the `compgen -W` wordlist of flag candidates for a single command: every spelling,
 * negations included, escaped because `compgen` expands each word (a short may be `-$`).
 */
function flagWordlist(node: CompletionCommand): string {
	return node.flags.flatMap((flag) => flag.spellings.map(bashCompgenWord)).join(" ");
}

/** `cmd_path` of `name` under `parentPath`; the root path is `""`. */
function childPath(parentPath: string, name: string): string {
	return parentPath === "" ? name : `${parentPath}:${name}`;
}

interface BashCase {
	/**
	 * `<parent-path>|<word>` — empty parent path is `""`, child paths use
	 * `:` as a separator (e.g. `"deploy:prod"`).
	 */
	key: string;
	/** New `cmd_path` to set when this branch matches. */
	cmdPath: string;
	subcmds: string;
	flags: string;
	/** Space-separated list of flag spellings that take a value at this depth. */
	valueFlags: string;
	boolShorts: string;
}

/**
 * Recursively collect every (parent-path, child-word) edge in the command
 * tree as a `case` branch the dispatch loop can consume. Aliases are
 * surfaced as additional `case` keys that resolve to the same `cmd_path`,
 * matching the router's alias-aware behaviour.
 */
function collectPathCases(
	parentPath: string,
	parent: CompletionCommand,
	out: Array<BashCase>,
): void {
	for (const sub of parent.subCommands) {
		const newPath = childPath(parentPath, sub.name);
		const branch = {
			cmdPath: newPath,
			subcmds: subcmdWordlist(sub),
			flags: flagWordlist(sub),
			valueFlags: valueFlagWordlist(sub),
			boolShorts: booleanShorts(sub).join(" "),
		};
		for (const name of [sub.name, ...(sub.aliases ?? [])]) {
			out.push({ key: `${parentPath}|${name}`, ...branch });
		}
		collectPathCases(newPath, sub, out);
	}
}

/**
 * One `case` branch per spelling of a flag with explicit value completion.
 * The spec makes these modes mutually exclusive per flag, and spellings are
 * unique per command, so each key maps to exactly one mode.
 *
 * - `kind: "choices"`  — offer the static value list.
 * - `kind: "path"`     — emit `compgen -f` candidates for the value token
 *                       via the line-preserving `__<bin>_file_candidates`.
 * - `kind: "suppress"` — disable the `complete -o default` file fallback
 *                       so url/json flags don't get filenames offered.
 * - `kind: "complete"` — offer what `<bin> __complete` prints for the flag's
 *                       `complete` function.
 */
type FlagValueCase = {
	/** `<cmd_path>|<flag-spelling>` (long, short, or alias). */
	key: string;
} & FlagValueMode;

type FlagValueMode =
	| {
			kind: "choices";
			/** Space-joined value list; choices are validated, so no per-word quoting. */
			values: string;
	  }
	| { kind: "path" | "suppress" }
	| { kind: "complete"; address: string };

/**
 * Walk every flag at every depth and emit one {@link FlagValueCase} per
 * spelling (long, short, alias) so the lookup is constant-time regardless
 * of how the user wrote the flag. Plain value flags are omitted; they fall
 * through to `complete -o default`.
 */
function collectFlagValueCases(
	cmdPath: string,
	node: CompletionCommand,
	out: Array<FlagValueCase>,
): void {
	for (const flag of node.flags) {
		let mode: FlagValueMode;
		if (flag.complete !== undefined) {
			mode = { kind: "complete", address: flag.complete };
		} else if (flag.choices !== undefined) {
			// Choice values are validated to a safe character set, so we can
			// emit them bare inside the `compgen -W` wordlist without per-
			// candidate quoting. This keeps the generated script readable.
			mode = { kind: "choices", values: flag.choices.join(" ") };
		} else if (flag.valueCompletion !== undefined) {
			mode = { kind: flag.valueCompletion === "files" ? "path" : "suppress" };
		} else {
			continue;
		}
		for (const spelling of flag.spellings) {
			out.push({ key: `${cmdPath}|${spelling}`, ...mode });
		}
	}
	for (const sub of node.subCommands) {
		const subPath = childPath(cmdPath, sub.name);
		collectFlagValueCases(subPath, sub, out);
	}
}

function slotActions(arg: CompletionArg): string {
	const actions: Array<string> = [];
	if (arg.complete !== undefined) {
		actions.push(`pos_complete=${bashSingleQuote(arg.complete)}`);
	} else if (arg.choices !== undefined) {
		actions.push(`pos_choices="${bashDoubleQuoteInner(arg.choices.join(" "))}"`);
	}
	// A url/json argument can also have a live completer.
	if (arg.valueCompletion === "none") {
		actions.push("compopt +o default 2>/dev/null");
	}
	return actions.join("; ");
}

/** A command whose last argument is `variadic: "afterDoubleDash"`. */
interface DdCommand {
	cmdPath: string;
	/** The argument's slot index. */
	slot: number;
	/** `true` when the argument before it is variadic, so it takes every slot before `--`. */
	beforeVariadic: boolean;
}

function valueFlagWordlist(node: CompletionCommand): string {
	return node.flags.flatMap((flag) => (flag.takesValue ? flag.spellings : [])).join(" ");
}

export function renderBash(
	spec: CompletionCommand,
	binName: string,
	version: string,
	command = "completion",
): string {
	const ident = toShellIdent(binName);
	const fnName = `_${ident}`;
	const initFn = `__${ident}_init_completion`;
	const walkFn = `__${ident}_walk`;

	const rootSubcmds = subcmdWordlist(spec);
	const rootFlags = flagWordlist(spec);
	const rootValueFlags = valueFlagWordlist(spec);

	const pathCases: Array<BashCase> = [];
	collectPathCases("", spec, pathCases);

	const flagValueCases: Array<FlagValueCase> = [];
	collectFlagValueCases("", spec, flagValueCases);

	const argCases: Array<string> = [];
	const ddCommands: Array<DdCommand> = [];
	const passthroughPaths: Array<string> = [];
	function collectArgCases(cmdPath: string, node: CompletionCommand): void {
		const slots: Array<string> = [];
		let fallback: string | undefined;
		for (const [slot, arg] of node.args.entries()) {
			const actions = slotActions(arg);
			if (arg.variadic === "passthrough") {
				passthroughPaths.push(cmdPath);
			}
			if (arg.variadic === "afterDoubleDash") {
				ddCommands.push({ cmdPath, slot, beforeVariadic: node.args[slot - 1]?.variadic === true });
			} else if (arg.variadic) {
				if (actions) {
					fallback = `\t\t\t\t\t*) if (( pos_idx >= ${slot} )); then ${actions}; fi ;;`;
				}
				continue;
			}
			// Even an empty afterDoubleDash slot must match before the preceding variadic's wildcard.
			if (actions || fallback) {
				slots.push(`\t\t\t\t\t${slot}) ${actions} ;;`);
			}
		}
		if (fallback) {
			slots.push(fallback);
		}
		if (slots.length > 0) {
			argCases.push(
				`\t\t\t"${bashDoubleQuoteInner(cmdPath)}")`,
				'\t\t\t\tcase "$pos_idx" in',
				slots.join("\n"),
				"\t\t\t\tesac",
				"\t\t\t\t;;",
			);
		}
		for (const sub of node.subCommands) {
			collectArgCases(childPath(cmdPath, sub.name), sub);
		}
	}
	collectArgCases("", spec);
	const passthroughAlts = passthroughPaths
		.map((path) => `"${bashDoubleQuoteInner(path)}"`)
		.join("|");

	const lines: Array<string> = [];

	// Emit one `case` over `$subject` for the value token `$value`. The
	// equals form passes `prefix`, the `--flag=` head each candidate needs
	// when Readline replaces the whole word (empty when `=` breaks words).
	const pushFlagValueCase = (indent: string, subject: string, value: string, prefix?: string) => {
		if (flagValueCases.length === 0) {
			return;
		}
		lines.push(`${indent}case "$cmd_path|${subject}" in`);
		for (const c of flagValueCases) {
			lines.push(`${indent}\t"${bashDoubleQuoteInner(c.key)}")`);
			if (c.kind === "choices") {
				const prefixArg = prefix === undefined ? "" : `-P "${prefix}" `;
				lines.push(
					`${indent}\t\tCOMPREPLY=( $(compgen ${prefixArg}-W "${bashDoubleQuoteInner(c.values)}" -- "${value}") )`,
				);
			} else if (c.kind === "path") {
				lines.push(`${indent}\t\t__${ident}_file_candidates "${prefix ?? ""}" "${value}"`);
			} else if (c.kind === "complete") {
				lines.push(
					`${indent}\t\t__${ident}_complete "${prefix ?? ""}" "${value}" ${bashSingleQuote(c.address)}`,
				);
			} else {
				lines.push(`${indent}\t\tcompopt +o default 2>/dev/null`);
			}
			lines.push(`${indent}\t\treturn`, `${indent}\t\t;;`);
		}
		lines.push(`${indent}esac`);
	};

	lines.push(
		`# completion script for ${binName} v${version} — regenerate with: ${binName} ${command} bash`,
		"",

		// Cobra-style init shim. Provides cur/prev/words/cword without depending
		// on the bash-completion package. Adapted from spf13/cobra's
		// bash_completionsV2.
		// Readline splits `--flag=value` at `=` and `node:22` at `:`; the shim
		// joins them back, as `_init_completion -n "=:"` does, so the walk sees
		// one word.
		// COMP_WORDS drops the spaces; COMP_LINE tells `--flag=value` from
		// `--flag= value`. A word that is not a prefix of the rest of the line
		// leaves `gap` at 0, so the shim joins as if no space were there.
		`${initFn}() {`,
		"\tCOMPREPLY=()",
		"\twords=()",
		'\tlocal w joined=0 gap line="$COMP_LINE"',
		'\tfor w in "${COMP_WORDS[@]:0:COMP_CWORD+1}"; do',
		"\t\tgap=0",
		'\t\tif [[ "$line" == [[:space:]]* ]]; then gap=1; line="${line#"${line%%[![:space:]]*}"}"; fi',
		'\t\tline="${line#"$w"}"',
		'\t\tif (( ! gap && ${#words[@]} > 0 )) && [[ -n "$w" && "$w" != *[!=:]* ]]; then',
		'\t\t\twords[${#words[@]}-1]+="$w"; joined=1',
		"\t\telif (( joined && ! gap )); then",
		'\t\t\twords[${#words[@]}-1]+="$w"; joined=0',
		"\t\telse",
		// A word that starts with `:` or `=` takes the next piece too.
		'\t\t\twords[${#words[@]}]="$w"; joined=0',
		'\t\t\tif [[ -n "$w" && "$w" != *[!=:]* ]]; then joined=1; fi',
		"\t\tfi",
		"\tdone",
		"\tcword=$(( ${#words[@]} - 1 ))",
		'\tcur="${words[cword]}"',
		'\tif (( cword > 0 )); then prev="${words[cword-1]}"; else prev=""; fi',
		"}",
		"",

		// Only a final value short consumes the next word. Quote each short to match punctuation literally.
		`__${ident}_value_flag() {`,
		'\tlocal token="$1"',
		'\tif [[ "$token" == -[^-]?* ]]; then',
		"\t\twhile (( ${#token} > 2 )); do",
		'\t\t\t[[ " $boolShorts " == *" -${token:1:1} "* ]] || return 1',
		'\t\t\ttoken="-${token:2}"',
		"\t\tdone",
		"\tfi",
		'\t[[ " $valueFlags " == *" $token "* ]] || return 1',
		'\tvalueFlag="$token"',
		"}",
		"",
	);

	// Helper: append `compgen -f` matches for `$2` to COMPREPLY, each
	// prefixed with `$1` (`""` or `"--flag="`). Reads line by line so a
	// filename containing spaces or glob characters stays one candidate;
	// `COMPREPLY=( $(compgen -f …) )` word-splits and glob-expands it.
	// Here-string + `read` (not `mapfile`) keeps Bash 3/macOS working.
	// `compopt -o filenames` makes readline quote the inserted candidate;
	// it is absent on Bash 3, where candidates are inserted unquoted.
	// Filenames containing newlines remain unsupported (compgen output is
	// newline-delimited).
	if (flagValueCases.some((c) => c.kind === "path")) {
		lines.push(
			`__${ident}_file_candidates() {`,
			"\tlocal f",
			"\tcompopt -o filenames 2>/dev/null || :",
			"\twhile IFS= read -r f; do",
			'\t\tif [[ -n "$f" ]]; then COMPREPLY[${#COMPREPLY[@]}]="$1$f"; fi',
			'\tdone <<< "$(compgen -f -- "$2")"',
			"}",
			"",
		);
	}

	// Helper: append the values `<bin> __complete` prints for the address
	// `$3` and the word `$2` that start with `$2`, each prefixed with `$1`
	// and quoted with `%q` (a value is data, not shell code), and keep file
	// names out. The word is as typed, so a value also matches in its quoted
	// spelling: `free\ t` finds `free tier`. Its errors stay off the terminal.
	if (hasComplete(spec)) {
		lines.push(
			`__${ident}_complete() {`,
			"\tlocal c q",
			"\tcompopt +o default 2>/dev/null || :",
			"\twhile IFS= read -r c; do",
			'\t\tprintf -v q %q "$c"',
			'\t\tif [[ -n "$c" ]] && [[ "$c" == "$2"* || "$q" == "$2"* ]]; then COMPREPLY[${#COMPREPLY[@]}]="$1$q"; fi',
			`\tdone <<< "$(${bashSingleQuote(binName)} __complete -- "$3" "$2" 2>/dev/null)"`,
			"}",
			"",
		);
	}

	// Main completion function. The walk offers each candidate as a whole
	// word. Readline replaces only the text after the word's last break, so
	// the part of the word before it is taken off each candidate, as
	// bash-completion's `__ltrim_colon_completions` does for `:`.
	lines.push(
		`${fnName}() {`,
		"\tlocal cur prev words cword",
		"\tif declare -F _init_completion >/dev/null 2>&1; then",
		'\t\t_init_completion -n "=:" || return',
		"\telse",
		`\t\t${initFn} || return`,
		"\tfi",
		`\t${walkFn}`,
		'\tlocal _breaks="" _kept _quoted _n',
		'\tif [[ "$COMP_WORDBREAKS" == *=* ]]; then _breaks+="="; fi',
		'\tif [[ "$COMP_WORDBREAKS" == *:* ]]; then _breaks+=":"; fi',
		'\tif [[ -z "$_breaks" || "$cur" != *[$_breaks]* ]]; then return 0; fi',
		'\t_kept="${cur%"${cur##*[$_breaks]}"}"',
		// A live value is quoted with `%q`, which may write the kept part another way (`a\,b:`).
		'\tprintf -v _quoted %q "$_kept"',
		"\tfor (( _n = 0; _n < ${#COMPREPLY[@]}; _n++ )); do",
		'\t\tif [[ "${COMPREPLY[_n]}" == "$_kept"* ]]; then',
		'\t\t\tCOMPREPLY[_n]="${COMPREPLY[_n]#"$_kept"}"',
		"\t\telse",
		'\t\t\tCOMPREPLY[_n]="${COMPREPLY[_n]#"$_quoted"}"',
		"\t\tfi",
		"\tdone",
		"}",
		"",

		// The walk: reads and edits the caller's cur, prev, words and cword.
		`${walkFn}() {`,
		// A short quoted for insertion (`-\'`) is compared in its literal spelling.
		"\tlocal _n",
		"\tfor (( _n = 1; _n < cword; _n++ )); do",
		'\t\tif [[ "${words[_n]}" == -\\\\? ]]; then words[_n]="-${words[_n]:2}"; fi',
		"\tdone",
		'\tif (( cword > 0 )); then prev="${words[cword-1]}"; fi',
		"",
		'\tlocal cmd_path=""',
		`\tlocal subcmds="${bashDoubleQuoteInner(rootSubcmds)}"`,
		`\tlocal flags="${bashDoubleQuoteInner(rootFlags)}"`,
		`\tlocal valueFlags="${bashDoubleQuoteInner(rootValueFlags)}"`,
		`\tlocal boolShorts="${bashDoubleQuoteInner(booleanShorts(spec).join(" "))}"`,
		"\tlocal valueFlag i=1",
		"\tlocal end_of_options=0",
		"",
		"\twhile (( i < cword )); do",
		'\t\tlocal w="${words[$i]}"',
		// `--` terminator: stop subcommand routing; the scan below sees it.
		'\t\tif [[ "$w" == "--" ]]; then',
		"\t\t\tbreak",
		"\t\tfi",
		// `--name=value` form: the equals sign is part of one token, so we
		// don't need to skip a following value token.
		'\t\tif [[ "$w" == --*=* ]]; then',
		"\t\t\t((i++)); continue",
		"\t\tfi",
		// Bare flag: if it's a value-taking flag, skip the value too. A lone `-` (stdin) is a positional.
		'\t\tif [[ "$w" == -?* ]]; then',
		`\t\t\tif __${ident}_value_flag "$w"; then ((i+=2)); else ((i++)); fi`,
		"\t\t\tcontinue",
		"\t\tfi",
		'\t\tcase "$cmd_path|$w" in',
	);
	for (const c of pathCases) {
		lines.push(
			`\t\t\t"${bashDoubleQuoteInner(c.key)}")`,
			`\t\t\t\tcmd_path="${bashDoubleQuoteInner(c.cmdPath)}"`,
			`\t\t\t\tsubcmds="${bashDoubleQuoteInner(c.subcmds)}"`,
			`\t\t\t\tflags="${bashDoubleQuoteInner(c.flags)}"`,
			`\t\t\t\tvalueFlags="${bashDoubleQuoteInner(c.valueFlags)}"`,
			`\t\t\t\tboolShorts="${bashDoubleQuoteInner(c.boolShorts)}"`,
			"\t\t\t\t;;",
		);
	}
	lines.push(
		"\t\t\t*) break ;;",
		"\t\tesac",
		"\t\t((i++))",
		"\tdone",
		"",
		// Routing stops at the first positional, so look for `--` up to the
		// cursor. Core reads `--` right after a value flag as a missing value,
		// so any `--` here ends options.
		"\tlocal _dd",
		"\tfor (( _dd = i; _dd < cword; _dd++ )); do",
		'\t\tif [[ "${words[_dd]}" == "--" ]]; then end_of_options=1; break; fi',
		"\tdone",
	);
	// Routing stopped at the first positional: before the cursor, a `"passthrough"`
	// argument has taken it and every word since, flags included.
	if (passthroughPaths.length > 0) {
		lines.push(
			'\tcase "$cmd_path" in',
			`\t\t${passthroughAlts}) if (( i < cword )); then end_of_options=1; fi ;;`,
			"\tesac",
		);
	}
	lines.push(
		"",
		// After `--` nothing is a flag or a flag value: skip to positional slots.

		// `--name=value` partial: split, look up, then offer choice values or
		// path candidates, or suppress the file fallback. `compgen -P` / the
		// helpers prefix each with `${_flag}=` to make it the whole word.
		'\tif (( ! end_of_options )) && [[ "$cur" == --*=* ]]; then',
		'\t\tlocal _flag="${cur%%=*}"',
		'\t\tlocal _value="${cur#*=}"',
		'\t\tlocal _prefix="${_flag}="',
	);
	pushFlagValueCase("\t\t", "$_flag", "$_value", "$_prefix");
	// Free-form `--name=value`: let bash file-complete the value portion.
	lines.push(
		"\t\treturn",
		"\tfi",
		"",
		`\tif (( ! end_of_options )) && __${ident}_value_flag "$prev"; then`,
	);
	if (flagValueCases.length > 0) {
		pushFlagValueCase("\t\t", "$valueFlag", "$cur");
	}
	lines.push(
		"\t\treturn",
		"\tfi",
		"",

		// Default branch: flags vs subcmds vs positional choices.
		// Line by line: an unquoted `$(compgen …)` would glob-expand a short such as `-*`.
		// Readline inserts a candidate as typed text, so `%q` keeps a short such as `-'` one word.
		'\tif (( ! end_of_options )) && [[ "$cur" == -* ]]; then',
		"\t\tlocal _flag_word",
		"\t\twhile IFS= read -r _flag_word; do",
		'\t\t\tif [[ -n "$_flag_word" ]]; then printf -v _flag_word %q "$_flag_word"; COMPREPLY[${#COMPREPLY[@]}]="$_flag_word"; fi',
		'\t\tdone <<< "$(compgen -W "$flags" -- "$cur")"',
		"\telse",
	);
	if (argCases.length > 0) {
		// Count completed positional tokens between the resolved command
		// path and the cursor. Before `--`, token classes we *skip*:
		//  - `--name=value`        (single token, value is inlined)
		//  - bare flags `-?*`      (and the next token if the flag takes a value)
		// What remains is positional values. Every token after `--` is one
		// (`pos_after`). `pos_idx` is the slot the cursor is currently
		// filling (0 for the first positional slot).
		lines.push(
			"\t\tlocal pos_idx=0",
			"\t\tlocal pos_after=0",
			"\t\tlocal _pidx_dd=0",
			"\t\tlocal _pidx_j=$i",
			"\t\tlocal _pidx_skip_next=0",
			"\t\twhile (( _pidx_j < cword )); do",
			'\t\t\tlocal _pidx_w="${words[$_pidx_j]}"',
			"\t\t\tif (( _pidx_dd )); then",
			"\t\t\t\tpos_after=$((pos_after + 1))",
			"\t\t\t\t((_pidx_j++)); continue",
			"\t\t\tfi",
			"\t\t\tif (( _pidx_skip_next )); then",
			"\t\t\t\t_pidx_skip_next=0",
			"\t\t\t\t((_pidx_j++)); continue",
			"\t\t\tfi",
			'\t\t\tif [[ "$_pidx_w" == "--" ]]; then',
			"\t\t\t\t_pidx_dd=1",
			"\t\t\t\t((_pidx_j++)); continue",
			"\t\t\tfi",
			'\t\t\tif [[ "$_pidx_w" == --*=* ]]; then',
			"\t\t\t\t((_pidx_j++)); continue",
			"\t\t\tfi",
			'\t\t\tif [[ "$_pidx_w" == -?* ]]; then',
			`\t\t\t\tif __${ident}_value_flag "$_pidx_w"; then _pidx_skip_next=1; fi`,
			"\t\t\t\t((_pidx_j++)); continue",
			"\t\t\tfi",
			// Use `pos_idx=$((pos_idx + 1))` rather than `((pos_idx++))` so the
			// statement's exit code is always 0. Bash treats `((expr))` as
			// false when `expr` evaluates to 0, and `((pos_idx++))` evaluates
			// to the *old* value of `pos_idx` — incrementing from 0 to 1
			// would return exit code 1, which kills consumers that source
			// the script under `set -e`.
			"\t\t\tpos_idx=$((pos_idx + 1))",
			"\t\t\t((_pidx_j++))",
			"\t\tdone",
			// Core routes a subcommand only as the first positional before `--`; decide
			// before the slot remap below, which hides slot 0 from an `"afterDoubleDash"` argument.
			"\t\tlocal _pidx_first=$(( pos_idx == 0 && ! end_of_options ))",
		);
		// Tokens after `--` keep filling slots in order, except that an
		// `"afterDoubleDash"` argument takes them all and nothing before `--`.
		// Slot -1 matches no case.
		if (ddCommands.length === 0) {
			lines.push("\t\tpos_idx=$((pos_idx + pos_after))");
		} else {
			lines.push('\t\tcase "$cmd_path" in');
			for (const dd of ddCommands) {
				lines.push(
					`\t\t\t"${bashDoubleQuoteInner(dd.cmdPath)}")`,
					"\t\t\t\tif (( end_of_options )); then",
					`\t\t\t\t\tpos_idx=${dd.slot}`,
					`\t\t\t\telif (( pos_idx >= ${dd.slot} )); then`,
					`\t\t\t\t\tpos_idx=${dd.beforeVariadic ? dd.slot - 1 : -1}`,
					"\t\t\t\tfi",
					"\t\t\t\t;;",
				);
			}
			lines.push("\t\t\t*) pos_idx=$((pos_idx + pos_after)) ;;", "\t\tesac");
		}
		// A `"passthrough"` argument's command binds every word from its first positional
		// on, flags and `--` included; a leading `--` is counted by the walk above.
		if (passthroughPaths.length > 0) {
			lines.push(
				'\t\tcase "$cmd_path" in',
				`\t\t\t${passthroughAlts}) if (( i < cword )) && [[ "\${words[i]}" != "--" ]]; then pos_idx=$((cword - i)); fi ;;`,
				"\t\tesac",
			);
		}
		lines.push(
			'\t\tlocal pos_choices=""',
			'\t\tlocal pos_complete=""',
			'\t\tcase "$cmd_path" in',
			argCases.join("\n"),
			"\t\tesac",
			// At slot 0, blend positional choices with subcommand candidates so
			// commands that offer BOTH a positional choice list AND subcommands
			// surface both. At slot >0 we never offer subcommands.
			// compgen fails without a match, which `set -e` callers would exit on; after
			// `--` a dash-led word lands here and usually matches nothing.
			"\t\tif (( _pidx_first )); then",
			'\t\t\tCOMPREPLY=( $(compgen -W "$pos_choices $subcmds" -- "$cur") ) || :',
			"\t\telse",
			'\t\t\tCOMPREPLY=( $(compgen -W "$pos_choices" -- "$cur") ) || :',
			"\t\tfi",
			'\t\tif [[ -n "$pos_complete" ]]; then',
			`\t\t\t__${ident}_complete "" "$cur" "$pos_complete"`,
			"\t\tfi",
		);
	} else {
		lines.push(
			"\t\tif (( ! end_of_options )); then",
			'\t\t\tCOMPREPLY=( $(compgen -W "$subcmds" -- "$cur") )',
			"\t\tfi",
		);
	}
	lines.push(
		"\tfi",
		"}",
		"",

		// Registration. `-o default` lets bash fall through to filename
		// completion when our wordlists return nothing — handy for free
		// positional args that take filesystem paths and for free-form
		// flag values after we `return` without setting COMPREPLY.
		`complete -o default -F ${fnName} ${bashSingleQuote(binName)}`,
	);

	return `${lines.join("\n")}\n`;
}
