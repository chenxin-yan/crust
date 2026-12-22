import { definingOf, foreignHandle } from "../api/context-keys.ts";
import type { AnyContextFactory, AnyContextInstance } from "../api/context.ts";
import { extensionRuntimes } from "../api/extension-keys.ts";
import type { ExtensionData } from "../api/extension.ts";
import type { OutputSchema } from "../parsing/schema.ts";
import type { ArgsDef, CommandMeta, FlagsDef } from "../types.ts";
import type { AnyCommandDefinition } from "./crust.ts";
import { commandDefinitionInternal, createCommandNode, registerFlag } from "./node.ts";
import type { AddedChild, CommandAction, CommandNode, CommandPrinter } from "./node.ts";
import type { CommandGroup } from "./snapshot.ts";

/** Immutable local data. Neither a parent nor an invocation is captured here. */
export interface CommandDeclaration {
	readonly meta: CommandMeta;
	readonly source?: string;
	readonly expand?: () => CommandDeclaration;
	readonly args?: ArgsDef;
	readonly flags?: FlagsDef;
	readonly providedContexts?: ReadonlyArray<AnyContextInstance>;
	readonly demands?: ReadonlyArray<AnyContextFactory | AnyContextInstance>;
	readonly usedExtensions?: CommandNode["usedExtensions"];
	readonly extensions?: CommandNode["extensions"];
	readonly addedChildren?: AddedChild | undefined;
	readonly groups?: ReadonlyArray<CommandGroup>;
	readonly run?: CommandAction;
	readonly print?: CommandPrinter;
	readonly outputSchema?: OutputSchema;
}

// .use(factory) retains only an id. An instance retains the defining record,
// even if it provides no Contexts.
function isInstance(use: CommandNode["usedExtensions"][number]): use is ExtensionData {
	return use.provide !== undefined;
}

function checkExtension(extension: ExtensionData): void {
	if (!extensionRuntimes.has(extension)) {
		throw foreignHandle(extension);
	}
}

/** Allocate parsing and routing state only for the selected placement. */
export function materialize(definition: AnyCommandDefinition): CommandNode {
	const declaration = definition[commandDefinitionInternal];
	const body = declaration.expand?.() ?? declaration;
	const node = createCommandNode(declaration.meta.name);
	// A renamed definition shares its deferred body but not its name or aliases.
	node.meta = { ...declaration.meta };
	if (body.args) {
		node.args = body.args;
	}
	if (body.flags) {
		for (const [name, flag] of Object.entries(body.flags)) {
			registerFlag(node, name, flag, "local");
		}
	}
	// A child can pass its own copy's builder checks. Verify every handle against
	// the host before selecting either runtime, even in a built CLI.
	if (body.providedContexts) {
		body.providedContexts.forEach(definingOf);
		node.providedContexts = body.providedContexts;
	}
	if (body.demands) {
		body.demands.forEach(definingOf);
		node.demands = body.demands;
	}
	if (body.usedExtensions) {
		for (const use of body.usedExtensions) {
			if (isInstance(use)) {
				checkExtension(use);
			}
		}
		node.usedExtensions = body.usedExtensions;
	}
	if (body.extensions) {
		body.extensions.forEach(checkExtension);
		node.extensions = body.extensions;
	}
	if (body.groups) {
		node.groups = body.groups;
	}
	node.addedChildren = body.addedChildren;
	if (body.run) {
		node.run = body.run;
	}
	if (body.print) {
		node.print = body.print;
	}
	if (body.outputSchema) {
		node.outputSchema = body.outputSchema;
	}
	return node;
}
