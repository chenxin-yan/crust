import type { CommandSnapshot, ValueType } from "@crustjs/core";
import { buildCommandDocumentation } from "@crustjs/core/tooling";
import type {
	CommandDocumentation,
	DocumentationArg,
	DocumentationFlag,
} from "@crustjs/core/tooling";

import { choiceCompleter, completerOf } from "./complete.ts";
import { assertSafeIdentifier, sanitizeFreeText } from "./escape.ts";
import type { CompletionArg, CompletionCommand, CompletionFlag, StringCompletion } from "./spec.ts";

/**
 * Normalise an optional description: strip ANSI, then drop empty results.
 * Returning `undefined` (rather than `""`) makes templates' presence checks
 * easy and keeps generated scripts tidy.
 */
function normaliseDescription(value: string | undefined): string | undefined {
	if (value === undefined) {
		return undefined;
	}
	const stripped = sanitizeFreeText(
		process.getBuiltinModule("node:util").stripVTControlCharacters(value),
	).trim();
	return stripped.length === 0 ? undefined : stripped;
}

type ValueShape =
	| { type: "boolean" }
	| { type: "number" }
	| ({ type: "string" } & StringCompletion);

/**
 * The completion shape of each Core value type. url/path/json consume string tokens but keep
 * their completion intent. A count takes no value, as a boolean.
 */
const VALUE_SHAPES = {
	boolean: { type: "boolean" },
	number: { type: "number" },
	count: { type: "boolean" },
	integer: { type: "number" },
	path: { type: "string", valueCompletion: "files" },
	url: { type: "string", valueCompletion: "none" },
	json: { type: "string", valueCompletion: "none" },
	string: { type: "string" },
} satisfies Record<ValueType | "count", ValueShape>;

/**
 * Map a Core value type onto its completion shape: a string with `choices` completes them, and
 * schema-backed args (`undefined`) complete as free-form strings.
 */
function valueShape(
	type: ValueType | "count" | undefined,
	choices: ReadonlyArray<string> | undefined,
): ValueShape {
	if (type === undefined) {
		return VALUE_SHAPES.string;
	}
	if (type === "string" && choices !== undefined && choices.length > 0) {
		return { type: "string", choices };
	}
	return VALUE_SHAPES[type];
}

/**
 * The `complete` address of the definition at `target` when the CLI answers for it: it has a
 * complete function, or `choices` the scripts cannot hold.
 */
function completeAddress(
	command: CommandSnapshot,
	node: CommandDocumentation,
	target: string,
	choices: ReadonlyArray<string> | undefined,
): { complete?: string } {
	return (completerOf(command, target) ?? choiceCompleter(choices)) === undefined
		? {}
		: { complete: [...node.path, target].join(" ") };
}

/**
 * Project a single documentation flag onto a `CompletionFlag`. A short may be any
 * character Core accepts (ripgrep's `-.`): the templates quote spellings for their shell.
 */
function walkFlag(
	def: DocumentationFlag,
	command: CommandSnapshot,
	node: CommandDocumentation,
): CompletionFlag {
	assertSafeIdentifier(def.name, "flag name");
	for (const alias of def.aliases) {
		assertSafeIdentifier(alias, "flag alias");
	}

	const description = normaliseDescription(def.description);
	const common: Pick<CompletionFlag, "name" | "spellings" | "description" | "multiple"> = {
		name: def.name,
		spellings: def.spellings,
	};
	if (description !== undefined) {
		common.description = description;
	}
	if (def.multiple || def.type === "count") {
		common.multiple = true;
	}

	const live = completeAddress(command, node, `--${def.name}`, def.choices);
	// The CLI answers for the value, so the choices stay out of the scripts.
	const shape = valueShape(def.type, live.complete === undefined ? def.choices : undefined);
	return shape.type === "boolean"
		? { ...common, ...shape, takesValue: false }
		: { ...common, ...shape, ...live, takesValue: true };
}

/** Project a single documentation argument onto a `CompletionArg`. */
function walkArg(
	def: DocumentationArg,
	command: CommandSnapshot,
	node: CommandDocumentation,
): CompletionArg {
	assertSafeIdentifier(def.name, "arg name");
	const description = normaliseDescription(def.description);
	const live = completeAddress(command, node, def.name, def.choices);
	const common: Pick<CompletionArg, "name" | "required" | "variadic" | "description"> = {
		name: def.name,
		required: def.required,
		variadic: def.variadic,
	};
	if (description !== undefined) {
		common.description = description;
	}
	return {
		...common,
		...valueShape(def.type, live.complete === undefined ? def.choices : undefined),
		...live,
	};
}

/** Build the completion model of a root Command Snapshot's visible tree. */
export function walkCommand(root: CommandSnapshot): CompletionCommand {
	return walkNode(root, buildCommandDocumentation(root));
}

function walkNode(command: CommandSnapshot, node: CommandDocumentation): CompletionCommand {
	assertSafeIdentifier(node.name, "command name");
	for (const alias of node.aliases) {
		assertSafeIdentifier(alias, "command alias");
	}
	const flags = node.flags.map((flag) => walkFlag(flag, command, node));
	const args = node.args.map((arg) => walkArg(arg, command, node));
	const subCommands = node.children.map((child) =>
		walkNode(command.subCommands[child.path.at(-1)!]!, child),
	);

	const result: CompletionCommand = {
		name: node.name,
		flags,
		args,
		subCommands,
	};

	if (node.aliases.length > 0) {
		result.aliases = node.aliases;
	}

	const description = normaliseDescription(node.description);
	if (description !== undefined) {
		result.description = description;
	}

	return result;
}
