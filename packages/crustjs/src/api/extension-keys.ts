import type { CrustCommandContext } from "../command/crust.ts";
import type { ExtensionTree } from "../command/extension-runtime.ts";
import type { MaterializeCommandDefinition } from "../command/extensions-install.ts";
import type { CommandNode } from "../command/node.ts";
import type { ArgvParseResult } from "../parsing/parser.ts";
import type { Awaitable, InvocationIO } from "../types.ts";
import type { ExtensionContext, ExtensionData, ExtensionDefaults } from "./extension.ts";

/** Interpret a validated action result. Only the selected printer receives the invocation's writers. */
export type ResultHandler = (
	result: unknown,
	context: { readonly exitCode: CrustCommandContext["exitCode"] },
) => Awaitable<((io: Pick<InvocationIO, "stdout" | "stderr">) => Awaitable<string | void>) | void>;

// Key by the sealed definition, not the public handle: spreading an Extension keeps its registration.
export const resultHandlers: WeakMap<object, ResultHandler> = /* @__PURE__ */ new WeakMap();

export interface Binding {
	readonly command: CommandNode;
	parsed: ArgvParseResult;
	defaults?:
		| {
				hints: Array<NonNullable<ExtensionDefaults["hints"]>>;
				positionals?: { add(values: ExtensionDefaults["args"]): void; commit(): void };
		  }
		| undefined;
}

// A routing-failure context has no parsed input to bind.
export const bindings: WeakMap<ExtensionContext, Binding | null> = /* @__PURE__ */ new WeakMap();

// Apart from `extension.ts`, so the rest of Core can reach the Extension runtime an Extension
// carries without importing `defineExtension()`, the only module that imports that runtime.

/**
 * @internal What Core does with Extensions: apply `extensions`, the final list of the application
 * at `node`, to the tree Core prepares.
 */
export type ExtensionRuntime = (
	node: CommandNode,
	extensions: ReadonlyArray<ExtensionData>,
	materializeCommandDefinition: MaterializeCommandDefinition,
) => ExtensionTree;

/**
 * @internal The runtime each Extension `defineExtension()` makes carries, by its record. Core
 * reaches every Extension operation through the Extensions an application extends, so a program
 * that extends nothing is bundled without them. Private to this copy of Core, as its Context
 * runtime is: an Extension from another copy carries none.
 */
export const extensionRuntimes: WeakMap<ExtensionData, ExtensionRuntime> =
	/* @__PURE__ */ new WeakMap();
