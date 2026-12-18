import { CrustError } from "../errors.ts";
import { matchFlagToken } from "../parsing/parser.ts";
import { isListed } from "../sections.ts";
import { childMetaOf, hasChildren } from "./node.ts";
import type { CommandNode } from "./node.ts";
import { createSnapshotProjector } from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";

/**
 * The result of resolving a command from an argv array.
 *
 * Contains the resolved (sub)command and argv after subcommand
 * resolution, and the full command path for help text rendering.
 */
export interface CommandRoute {
	/** The routed command (may be a subcommand of the original) */
	command: CommandNode;
	/** The argv after subcommand names have been consumed */
	argv: Array<string>;
	/** The command path for help text (e.g. ["crust", "generate", "command"]), root name first */
	commandPath: [string, ...Array<string>];
	/** The command each `commandPath` entry names, from the root to {@link CommandRoute.command}. */
	commands: Array<CommandNode>;
}

/** Build the COMMAND_NOT_FOUND error for an unknown child of `parent`. */
export function commandNotFound(
	parent: CommandNode,
	candidate: string,
	commandPath: ReadonlyArray<string>,
): CrustError<"COMMAND_NOT_FOUND"> {
	// Lazy: listing siblings reads only their static metadata, so an unrelated
	// broken recipe cannot replace this error.
	return commandNotFoundIn(createSnapshotProjector(parent)(parent), candidate, commandPath);
}

/** A command with subcommands and no action, run without one and without a `noAction` hook to take it. */
export function missingCommand(group: CommandNode): CrustError<"VALIDATION"> {
	const available = [...childMetaOf(group.subCommands)].flatMap(([name, meta]) =>
		meta.hidden ? [] : [name],
	);
	return new CrustError(
		"VALIDATION",
		`Missing command.${available.length > 0 ? ` Available: ${available.join(", ")}` : ""}`,
	);
}

/** The command path of each routed command's snapshot, recorded when an invocation reads it. */
export const snapshotPaths: WeakMap<
	CommandSnapshot,
	ReadonlyArray<string>
> = /* @__PURE__ */ new WeakMap();

/**
 * The `COMMAND_NOT_FOUND` error Core raises for an unknown subcommand `name` of `command`, so
 * an action that takes any word (a fallback for scripts or plugins) can decline one and
 * `didYouMean()` still suggests a subcommand.
 *
 * @param command - The command whose subcommand `name` is not: usually the action's `command`
 * @param name - The word that names no subcommand
 */
export function unknownCommand(
	command: CommandSnapshot,
	name: string,
): CrustError<"COMMAND_NOT_FOUND"> {
	return commandNotFoundIn(command, name, snapshotPaths.get(command) ?? [command.meta.name]);
}

function commandNotFoundIn(
	parentCommand: CommandSnapshot,
	candidate: string,
	commandPath: ReadonlyArray<string>,
): CrustError<"COMMAND_NOT_FOUND"> {
	return new CrustError("COMMAND_NOT_FOUND", `Unknown command "${candidate}".`, {
		input: candidate,
		available: Object.entries(parentCommand.subCommands).flatMap(([name, child]) =>
			isListed(child) ? [name] : [],
		),
		commandPath: [...commandPath],
		parentCommand,
	});
}

/**
 * Find a sibling whose `meta.aliases` contains the given candidate. Returns
 * the canonical sibling key and node when matched, otherwise `null`.
 *
 * Resolution intentionally records the **canonical** key on the
 * `CommandRoute.commandPath`, never the alias the user typed. This is
 * load-bearing: error messages, help titles, and downstream extensions read
 * `commandPath` and assume canonical names.
 */
function findAliasMatch(
	subCommands: Record<string, CommandNode>,
	candidate: string,
): { canonicalName: string; node: CommandNode } | null {
	// Metadata only: building every child to read its aliases would defeat lazy preparation.
	for (const [name, meta, resolve] of childMetaOf(subCommands)) {
		if (meta.aliases?.includes(candidate)) {
			return { canonicalName: name, node: resolve() };
		}
	}
	return null;
}

/** The child `candidate` names, by canonical name first, then by alias. */
function findChild(
	subCommands: Record<string, CommandNode>,
	candidate: string,
): { canonicalName: string; node: CommandNode } | null {
	// hasOwn, not `in`: argv is untrusted, and `mycli constructor` would otherwise resolve
	// an inherited Object.prototype member and crash routing with a TypeError.
	const node = Object.hasOwn(subCommands, candidate) ? subCommands[candidate] : undefined;
	return node ? { canonicalName: candidate, node } : findAliasMatch(subCommands, candidate);
}

/**
 * The subcommands, from `node` down, that `rest` names before the first one that knows the
 * flag `token`: `app --force rm` where only `rm` has `--force`. Routing cannot step over the
 * flag itself, because only the command that knows a flag knows whether it takes a value.
 */
function subcommandKnowing(
	node: CommandNode,
	token: string,
	rest: ReadonlyArray<string>,
): Array<string> | undefined {
	const path: Array<string> = [];
	let isValue = false;
	for (const word of rest) {
		if (word === "--") {
			return undefined;
		}
		if (isValue) {
			isValue = false;
			continue;
		}
		let child: ReturnType<typeof findChild>;
		let match: ReturnType<typeof matchFlagToken>;
		try {
			child = findChild(node.subCommands, word);
			// This builds a lazy child off the route: one that cannot be built gives no hint.
			match = child ? matchFlagToken(child.node.flagSpellings, token) : undefined;
		} catch {
			return undefined;
		}
		if (!child) {
			// Routing would hand this word to the action's arguments, so no later subcommand runs.
			if (!word.startsWith("-") && node.run && node.args.length > 0) {
				return undefined;
			}
			// A known flag's value is not a subcommand name: routing sets both aside.
			const flag = matchFlagToken(node.flagSpellings, word);
			isValue = flag !== undefined && !(flag instanceof CrustError) && flag.pending !== undefined;
			// Otherwise a flag or a word routing rejects anyway.
			continue;
		}
		path.push(child.canonicalName);
		node = child.node;
		// `--force=1` on a boolean `--force` is still a flag this subcommand knows.
		if (!(
			match instanceof CrustError &&
			match.is("PARSE") &&
			match.details?.reason === "unknown-flag"
		)) {
			return path;
		}
	}
	return undefined;
}

/**
 * Route before parsing. Keep canonical names for aliases and forward known flags with
 * their values to the final parser. Unknown flags stop routing; `hint` diagnoses flags
 * that belong after a subcommand. Unmatched words require a positional argument.
 */
export function resolveCommand(
	command: CommandNode,
	argv: ReadonlyArray<string>,
	hint = false,
	lenient = false,
): CommandRoute {
	const path: [string, ...Array<string>] = [command.meta.name];
	const commands = [command];

	let current: CommandNode = command;
	let offset = 0;
	// Known flags (and their values) encountered before a subcommand name,
	// re-prepended for the resolved command's parser in token order.
	const skippedFlagTokens: Array<string> = [];

	while (offset < argv.length) {
		const subCommands = current.subCommands;
		if (!hasChildren(subCommands)) {
			// No subcommands defined — argv goes to the parser
			break;
		}

		const candidate = argv[offset];

		if (candidate === undefined) {
			break;
		}

		// `-` and `--` are not flags: the parser reads them.
		if (candidate.startsWith("-")) {
			const match = matchFlagToken(current.flagSpellings, candidate);
			if (match === undefined) {
				break;
			}
			if (match instanceof CrustError) {
				if (hint && match.is("PARSE") && match.details?.reason === "unknown-flag") {
					const later = subcommandKnowing(current, candidate, argv.slice(offset + 1));
					if (later) {
						throw new CrustError(
							"PARSE",
							`${match.message}; flags of subcommand "${later.join(" ")}" go after its name`,
							match.details,
						);
					}
				}
				break;
			}
			skippedFlagTokens.push(candidate);
			offset++;
			const value = argv[offset];
			if (match.pending && value !== undefined) {
				skippedFlagTokens.push(value);
				offset++;
			}
			continue;
		}

		// We record the canonical sibling key on the path, NOT an alias the user
		// typed — downstream help/extensions assume `commandPath` only ever contains canonical names.
		const child = findChild(subCommands, candidate);
		if (child) {
			current = child.node;
			path.push(child.canonicalName);
			commands.push(child.node);
			offset++;
			continue;
		}

		// A command's action is its default: a word its arguments can take is theirs.
		if (current.run && current.args.length > 0) {
			break;
		}

		if (lenient) {
			break;
		}
		throw commandNotFound(current, candidate, path);
	}

	return {
		command: current,
		argv:
			skippedFlagTokens.length === 0
				? offset === 0
					? [...argv]
					: argv.slice(offset)
				: [...skippedFlagTokens, ...argv.slice(offset)],
		commandPath: path,
		commands,
	};
}
