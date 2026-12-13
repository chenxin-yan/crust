import { buildCommandDocumentation } from "../command/documentation.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import { choiceCompleter, completerOf } from "./complete.ts";
import type { Completer } from "./complete.ts";

/** The completer at a `__complete` address, if the tree under `root` has one there. */
export function completerAt(root: CommandSnapshot, address: string): Completer | undefined {
	const [, ...path] = address.split(" ");
	const target = path.pop() ?? "";
	let command: CommandSnapshot | undefined = root;
	for (const name of path) {
		command =
			command && Object.hasOwn(command.subCommands, name) ? command.subCommands[name] : undefined;
	}
	if (command === undefined) {
		return undefined;
	}
	const declared = completerOf(command, target);
	if (declared !== undefined) {
		return declared;
	}
	// The choices as the walk read them, schema `enum` included; this command alone, not its subtree.
	const { args, flags } = buildCommandDocumentation({ ...command, subCommands: {} });
	return choiceCompleter(
		target.startsWith("--")
			? flags.find((flag) => flag.name === target.slice(2))?.choices
			: args.find((arg) => arg.name === target)?.choices,
	);
}
