import { CrustError } from "../errors.ts";
import { matchFlagToken } from "../parsing/parser.ts";
import { isListed } from "../sections.ts";
import type { ChildEntry, CommandNode } from "./node.ts";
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
	// broken deferred body cannot replace this error.
	return commandNotFoundIn(createSnapshotProjector(parent)(parent), candidate, commandPath);
}

/** A command with subcommands and no action, run without one and without a `noAction` hook to take it. */
export function missingCommand(group: CommandNode): CrustError<"VALIDATION"> {
	const available = [...group.children.byName.values()].flatMap(({ name, meta }) =>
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

/** Canonical names win over aliases. Both spellings resolve the same parent edge. */
function findChild({ children }: CommandNode, candidate: string): ChildEntry | undefined {
	return children.byName.get(candidate) ?? children.byAlias?.get(candidate);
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
		const child = findChild(node, word);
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
		let match: ReturnType<typeof matchFlagToken>;
		try {
			// This builds a lazy child off the route: one that cannot be built gives no hint.
			node = node.children.resolve(child);
			match = matchFlagToken(node.flagSpellings, token);
		} catch {
			return undefined;
		}
		path.push(child.name);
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
	input?: { failedRoute?: CommandRoute },
): CommandRoute {
	const path: [string, ...Array<string>] = [command.meta.name];
	const commands = [command];

	let current: CommandNode = command;
	let offset = 0;
	// Known flags (and their values) encountered before a subcommand name,
	// re-prepended for the resolved command's parser in token order.
	const skippedFlagTokens: Array<string> = [];

	try {
		while (offset < argv.length) {
			if (current.children.byName.size === 0) {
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
			const child = findChild(current, candidate);
			if (child) {
				current = current.children.resolve(child);
				path.push(child.name);
				commands.push(current);
				offset++;
				continue;
			}

			// A command's action is its default: a word its arguments can take is theirs.
			if (current.run && current.args.length > 0) {
				break;
			}

			throw commandNotFound(current, candidate, path);
		}
	} catch (error) {
		if (input) {
			input.failedRoute = matched();
		}
		throw error;
	}

	return matched();

	function matched(): CommandRoute {
		return {
			command: current,
			argv:
				skippedFlagTokens.length === 0
					? argv.slice(offset)
					: [...skippedFlagTokens, ...argv.slice(offset)],
			commandPath: path,
			commands,
		};
	}
}
