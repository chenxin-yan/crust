import type { CommandSnapshot } from "../command/snapshot.ts";
import { isScriptChoice } from "./escape.ts";

/**
 * Live values for an argument or a flag that takes a value: called with the word being
 * completed (possibly empty), it returns that word's candidates. The shell keeps those that
 * start with the word.
 */
export type Completer = (typed: string) => ReadonlyArray<string> | Promise<ReadonlyArray<string>>;

/**
 * The completer that stands in for `choices` the scripts cannot hold as written, such as one
 * with a space: it answers with every choice, which the scripts quote as they insert it.
 */
export function choiceCompleter(choices: ReadonlyArray<string> | undefined): Completer | undefined {
	return choices?.every(isScriptChoice) === false ? () => choices : undefined;
}

/**
 * The completer `target` names on `command`: `--<name>` for a flag (an exclusive group's
 * member too), any other word for an argument.
 */
export function completerOf(command: CommandSnapshot, target: string): Completer | undefined {
	if (!target.startsWith("--")) {
		return command.args.find((arg) => arg.name === target)?.complete;
	}
	const name = target.slice(2);
	for (const [key, flag] of Object.entries(command.flags)) {
		if (key === name) {
			return flag.complete;
		}
		const member = flag.flags?.[name];
		if (member !== undefined) {
			return member.complete;
		}
	}
	return undefined;
}
