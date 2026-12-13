// Shells evaluate the generated scripts. Validate identifiers and quote free text and shorts per shell.

import {
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/utils/installed-command-name";

/**
 * The choice values the scripts hold as written: `us-east-1`, `1.0`, `text/plain`, `node@20`.
 * Whitespace, quotes and shell metacharacters would need escaping per shell inside the emitted
 * action lists (`compgen -W`, zsh `(...)`, fish `-a`), and a leading `-` reads as an option
 * there. A definition with any other choice is completed by the CLI instead, which the scripts
 * already quote: see `choiceCompleter`.
 */
const CHOICE_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.+:@/-]*$/;

export const isScriptChoice = (value: string): boolean => CHOICE_VALUE_PATTERN.test(value);

/**
 * Identifier shape accepted for command names, flag names, flag aliases,
 * and arg names.
 *
 * - First char must be alphanumeric (avoids leading `-` which `complete`
 *   would interpret as an option in bash/fish).
 * - Subsequent chars: alphanumeric, `_`, `.`, or `-`.
 * - Single-character names are allowed (covers one-character aliases).
 *
 * This is deliberately conservative. CLI authors who want a command
 * named `foo:bar` or `it's` are out of scope for v1 — every shell would
 * need bespoke escaping for `case` patterns, `compdef`, and fish
 * predicate code.
 */
const IDENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Throw if `name` is not a safe identifier; otherwise return it. */
export function assertSafeIdentifier(name: string, kind: string): string {
	if (!IDENT_PATTERN.test(name)) {
		throw new Error(
			`completion extension: invalid ${kind} ${JSON.stringify(name)} — ` +
				`must match ${IDENT_PATTERN}. ` +
				`Whitespace, quotes, and shell metacharacters are not supported.`,
		);
	}
	return name;
}

/** Map a validated CLI identifier to a shell function identifier. */
export function toShellIdent(name: string): string {
	return name.replaceAll(/[^A-Za-z0-9_]/g, "_");
}

/**
 * Validate the root command name, which is the installed command: the
 * program name in generated scripts and a filename in `--output-dir` mode.
 */
export function assertSafeBinName(binName: string): string {
	if (binName.length === 0) {
		throw new Error("completion extension: root command name must not be empty");
	}
	if (!isInstalledCommandName(binName)) {
		throw new Error(
			`completion extension: invalid root command name ${JSON.stringify(binName)} — ` +
				`it names the executable and the --output-dir files, so use ${INSTALLED_COMMAND_NAME_RULE}.`,
		);
	}
	// The root name is also emitted into shell scripts, so it must stay shell-safe even if
	// the installed-name rule widens.
	return assertSafeIdentifier(binName, "root command name");
}

/**
 * Strip control characters from `value` so it can be safely embedded in
 * a shell comment line or shell-quoted string without smuggling a
 * newline that would terminate the comment / break the quote nesting.
 *
 * Replaces NUL, CR, LF, vertical-tab, form-feed, other C0 controls, and DEL
 * with a single space; C1 controls (0x80-0x9F) pass through. We keep
 * horizontal tab as-is (descriptions occasionally use it for alignment).
 */
export function sanitizeFreeText(value: string): string {
	// Range covers C0 controls (NUL–BS, LF–US) plus DEL. We deliberately
	// keep horizontal tab (0x09) since descriptions occasionally use it
	// for alignment; everything else — including LF and CR — collapses
	// to a single space so callers can safely embed values in shell
	// comment lines and shell-quoted strings.
	// oxlint-disable-next-line eslint/no-control-regex -- matching C0 controls and DEL is the point: a newline or other control in a description would end a shell comment or break the quoting.
	return value.replaceAll(/[\u0000-\u0008\u000A-\u001F\u007F]/g, " ");
}

/**
 * Wrap `value` as a bash single-quoted shell word.
 *
 * Single quotes have no escape sequence in bash, so embedded single quotes
 * close-and-reopen the quote: `'foo'\''bar'`. This is the canonical
 * `printf %q`-style safe form: the result is always exactly one shell
 * token regardless of the input bytes (after sanitisation).
 *
 * Callers should pass values that have already had control characters
 * scrubbed via {@link sanitizeFreeText} when the value is free-form
 * (description, version, choice value).
 */
export function bashSingleQuote(value: string): string {
	return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * Escape one word of a `compgen -W` wordlist. `compgen` expands each word
 * (parameters, command substitution, quote removal) after splitting the list,
 * so a backslash before every other character keeps a spelling such as `-$`
 * or `-'` literal.
 */
export function bashCompgenWord(value: string): string {
	return value.replaceAll(/[^A-Za-z0-9_.-]/gu, String.raw`\$&`);
}

/**
 * Escape a single value for inclusion as a literal-matched key in a bash
 * `case` pattern, when the entire pattern is wrapped in double quotes.
 *
 * Inside `"..."` quotes, bash treats `*?[]{}|()` as literals, so the only
 * remaining concern is the double-quote characters in the active set:
 * `\`, `$`, `` ` ``, `"`. We escape those.
 *
 * The result is meant to be placed inside `"..."`; callers add the outer
 * quotes themselves so they can build patterns like
 * `"<path>|<word>"` from multiple escaped pieces.
 */
export function bashDoubleQuoteInner(value: string): string {
	return value.replaceAll(/[\\$`"]/g, String.raw`\$&`);
}

/**
 * Escape free-form text for use inside the `[...]` description bracket of
 * a zsh `_arguments` spec.
 *
 * `_arguments` parses spec strings with `:` as the field separator and
 * `[...]` as the description bracket; backslash escapes both. We also
 * scrub newlines (descriptions are one-liners in completion menus).
 * Shell quoting of the assembled spec belongs to {@link bashSingleQuote}.
 */
export function zshArgsDescription(value: string): string {
	return value
		.replaceAll("\\", String.raw`\\`)
		.replaceAll("[", String.raw`\[`)
		.replaceAll("]", String.raw`\]`)
		.replaceAll(":", String.raw`\:`)
		.replaceAll(/[\r\n]+/g, " ");
}

/**
 * Escape a flag spelling for the option-name part of an `_arguments` spec.
 * `_arguments` matches the name against the word as it stands on the command
 * line, so a character zsh quotes there (as `${(q)…}` does: `-$` reads `-\$`)
 * keeps its backslash; `:`, `+` and `=` are `_arguments` syntax and get one
 * too. A short `-+` or `-=` therefore completes its value only when typed
 * `-\+` or `-\=`.
 */
export function zshOptionName(spelling: string): string {
	return spelling.replaceAll(/["#$&'()*;<>?[\\\]^`{|}:+=]/gu, String.raw`\$&`);
}

/**
 * Escape a value for inclusion as the **name** field of a `_describe`
 * item (the part before the `:` description separator). `_describe`
 * splits each item on the first un-escaped `:`, so embedded colons
 * must be escaped. Backslashes also need escaping because they're the
 * escape character.
 *
 * The result is meant to be placed inside zsh single quotes by the
 * caller (we do NOT include outer quotes); call {@link bashSingleQuote}
 * on the assembled `name:desc` string when emitting.
 */
export function zshDescribeField(value: string): string {
	return value
		.replaceAll("\\", String.raw`\\`)
		.replaceAll(":", String.raw`\:`)
		.replaceAll(/[\r\n]+/g, " ");
}

/**
 * Wrap `value` as a fish single-quoted shell word. Fish single quotes
 * only escape `\\` and `\'`; everything else is literal.
 */
export function fishSingleQuote(value: string): string {
	return `'${value.replaceAll("\\", String.raw`\\`).replaceAll("'", String.raw`\'`)}'`;
}

/**
 * Wrap `value` as a PowerShell single-quoted string. PowerShell also reads
 * the typographic single quotes (U+2018–U+201B) as quote characters, so
 * every quote character is doubled.
 */
export function powershellSingleQuote(value: string): string {
	return `'${value.replaceAll(/['\u2018-\u201B]/g, "$&$&")}'`;
}
