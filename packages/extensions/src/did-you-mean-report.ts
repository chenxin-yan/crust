import type { CommandSnapshot, CrustError, ExtensionContext, FlagSnapshot } from "@crustjs/core";
import { isListed } from "@crustjs/core/tooling";

function levenshtein(a: string, b: string): number {
	const aLen = a.length;
	const bLen = b.length;

	if (aLen === 0) {
		return bLen;
	}
	if (bLen === 0) {
		return aLen;
	}

	// The previous row's distances to b's prefixes of length 1..bLen; its distance to "" is i - 1.
	const row = Uint32Array.from({ length: bLen }, (_, j) => j + 1);
	let left = 0;

	for (let i = 1; i <= aLen; i++) {
		let diagonal = i - 1;
		left = i;
		for (const [j, above] of row.entries()) {
			const cost = a[i - 1] === b[j] ? 0 : 1;
			const distance = Math.min(above + 1, left + 1, diagonal + cost);
			diagonal = above;
			row[j] = distance;
			left = distance;
		}
	}

	return left;
}

/**
 * The best suggestion for `input`: each candidate is the name to suggest and the
 * spellings that match it, so an alias maps back to its canonical name. The better
 * score of a candidate's spellings counts, and ties go to the alphabetically first name.
 *
 * A spelling matches when it starts with `input` (a forward-completion hint for a
 * typed prefix) or is within two edits of it, cobra's cutoff. An empty input matches
 * nothing. The reverse `input.startsWith(spelling)` shortcut is omitted: any 1–2 char
 * alias would falsely match every typo as distance 0.
 */
function findSuggestion(
	input: string,
	candidates: Iterable<readonly [name: string, spellings: ReadonlyArray<string>]>,
): string | undefined {
	if (input === "") {
		return undefined;
	}
	let bestName: string | undefined;
	let bestDistance = Infinity;

	for (const [name, spellings] of candidates) {
		let distance = Infinity;
		for (const spelling of spellings) {
			distance = Math.min(distance, spelling.startsWith(input) ? 0 : levenshtein(input, spelling));
		}
		if (
			distance <= 2 &&
			(bestName === undefined ||
				distance < bestDistance ||
				(distance === bestDistance && name.localeCompare(bestName) < 0))
		) {
			bestName = name;
			bestDistance = distance;
		}
	}

	return bestName;
}

/**
 * Listed subcommands, by canonical name and aliases. Hidden ones (e.g. `__complete`)
 * stay invocable by name but never leak into suggestions.
 */
function* commandCandidates(
	subCommands: Readonly<Record<string, CommandSnapshot>>,
): Generator<readonly [string, ReadonlyArray<string>]> {
	for (const [name, node] of Object.entries(subCommands)) {
		if (isListed(node)) {
			yield [name, [name, ...(node.meta.aliases ?? [])]];
		}
	}
}

/** Visible long spellings of `flags`, without dashes; an exclusive group's members stand for it. */
function* flagCandidates(
	flags: Readonly<Record<string, FlagSnapshot>>,
): Generator<readonly [string, ReadonlyArray<string>]> {
	for (const [name, flag] of Object.entries(flags)) {
		if (flag.hidden) {
			continue;
		}
		if (flag.flags) {
			yield* flagCandidates(flag.flags);
			continue;
		}
		const longs = [name, ...(flag.aliases ?? []).filter((alias) => alias.length > 1)];
		yield [name, longs];
		if (flag.negatable) {
			yield [`no-${name}`, longs.map((long) => `no-${long}`)];
		}
	}
}

/**
 * Append a suggestion to an unknown-flag error's message; loaded only when one occurs.
 * The error then renders as usual, so `--json` and Core's `Error:` line both carry it.
 */
export function suggestFlag(error: CrustError<"PARSE">, command: CommandSnapshot): void {
	const flag = error.details?.flag;
	// A one-letter name may be a short flag, and any short name is within two edits of it.
	if (flag === undefined || Array.from(flag).length < 2) {
		return;
	}
	const suggestion = findSuggestion(flag, flagCandidates(command.flags));
	// Core also reports a known flag as `unknown-flag` (e.g. one given as `--input` JSON).
	if (suggestion !== undefined && suggestion !== flag) {
		error.message += `. Did you mean "--${suggestion}"?`;
	}
}

/** Append the closest visible sibling to an unknown-command error's message, for a renderer that prints it. */
export function suggestCommand(error: CrustError<"COMMAND_NOT_FOUND">): void {
	const { input, parentCommand } = error.details;
	const suggestion = findSuggestion(input, commandCandidates(parentCommand.subCommands));
	const hint = ` Did you mean "${suggestion}"?`;
	// An application may throw one error object more than once.
	if (suggestion !== undefined && !error.message.endsWith(hint)) {
		error.message += hint;
	}
}

/** Report a command-not-found failure; loaded only when one occurs. */
export async function reportUnknownCommand(
	error: CrustError<"COMMAND_NOT_FOUND">,
	context: ExtensionContext,
	mode: "error" | "help",
	renderHelp: (command: CommandSnapshot, path: ReadonlyArray<string>) => Promise<string>,
): Promise<void> {
	const details = error.details;
	const suggestion = findSuggestion(
		details.input,
		commandCandidates(details.parentCommand.subCommands),
	);

	let message = `Unknown command "${details.input}".`;
	if (suggestion !== undefined) {
		message += ` Did you mean "${suggestion}"?`;
	}

	if (mode === "help") {
		context.stdout(message);
		context.stdout("");
		context.stdout(await renderHelp(details.parentCommand, details.commandPath));
		return;
	}

	if (details.available.length > 0) {
		message += `\n\nAvailable commands: ${details.available.join(", ")}`;
	}
	// Core preserves the nonzero exit code — rendering only here.
	context.stderr(message);
}
