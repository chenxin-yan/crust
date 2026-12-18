import type { ContextResolver, ErasedContextBag } from "../command/context-resolver.ts";
import type { ExtensionProvider } from "../command/extensions-install.ts";
import type { CommandNode } from "../command/node.ts";
import { CrustError } from "../errors.ts";
import type { InvocationIO } from "../types.ts";
import type { AnyContextFactory, AnyContextInstance } from "./context.ts";

// Apart from `context.ts`, so the rest of Core can unwrap a handle and reach the Context runtime
// it carries without importing `defineContext()`, the only module that imports that runtime.

/**
 * Adapter hook: the Context sources a bag was built from, exposed as a
 * non-enumerable symbol property. Reading it never starts construction.
 */
export const contextSources: unique symbol = /* @__PURE__ */ Symbol.for("crust.contextSources");

// Private to this copy of Core: a handle from another copy carries neither, and is refused.
const defining: unique symbol = /* @__PURE__ */ Symbol("crust.defining");
const contextRuntime: unique symbol = /* @__PURE__ */ Symbol("crust.contextRuntime");

/** @internal Immutable defining data retained through public structural copies. */
export interface Defining<T> {
	readonly [defining]: T;
}

/** @internal */
export type DefiningOf<T> = T extends Defining<unknown> ? T[typeof defining] : T;

/** @internal */
export function definingOf<T extends Defining<unknown>>(value: T): T[typeof defining] {
	const data = value[defining];
	if (data === undefined) {
		const name =
			"contextName" in value
				? value.contextName
				: "id" in value
					? value.id
					: "name" in value
						? value.name
						: undefined;
		throw new CrustError(
			"DEFINITION",
			`${typeof name === "string" ? `"${name}"` : "A value"} was defined by another copy of crustjs, or is not a Context or an Extension. Install a single version.`,
			{ reason: "foreign-handle" },
		);
	}
	return data;
}

/** @internal Freeze a public handle whose defining data is a separate record. */
export function sealHandle<T extends object, D>(handle: T, data: D): T & Defining<D> {
	return Object.freeze(Object.assign(handle, { [defining]: data }));
}

/** @internal The Context name a factory or instance provides. */
export function contextNameOf(source: AnyContextInstance | AnyContextFactory): string {
	return "contextName" in source ? source.contextName : source.name;
}

/** @internal Empty frozen Context bag for invocations with no Contexts. */
export function emptyContextBag(): ErasedContextBag {
	const bag: ErasedContextBag = {};
	Object.defineProperty(bag, contextSources, { value: Object.freeze([]) });
	return Object.freeze(bag);
}

/** @internal What Core does with Contexts, carried by every factory and instance `defineContext()` makes. */
export interface ContextRuntime {
	createResolver(
		contexts: ReadonlyArray<AnyContextInstance>,
		flagContexts: ReadonlyMap<string, ReadonlyArray<string>>,
		io: InvocationIO,
		disposal: AsyncDisposableStack,
		signal: AbortSignal,
	): ContextResolver;
	validateAvailability(
		contexts: ReadonlyArray<AnyContextInstance>,
		sources: ReadonlyArray<AnyContextInstance | AnyContextFactory>,
	): void;
	declaredContextFactories(factories: ReadonlyArray<AnyContextFactory>): Array<AnyContextFactory>;
	demandedFactories(demands: CommandNode["demands"]): Array<AnyContextFactory>;
	installFlags(node: CommandNode, demands: CommandNode["demands"]): void;
	provide(
		source: CommandNode,
		cloned: CommandNode,
		instances: ReadonlyArray<AnyContextInstance>,
	): void;
	checkProvidedFlags(
		node: CommandNode,
		inheritedDemands: ReadonlyArray<AnyContextFactory>,
		demands: CommandNode["demands"],
		hookContexts: ReadonlyArray<AnyContextFactory>,
	): void;
	installExtensionProviders(
		parent: CommandNode,
		providers: ReadonlyArray<ExtensionProvider>,
	): CommandNode;
	applyNodeContextSections(node: CommandNode, path: string, isRoot: boolean): void;
	mergeProvideReplacements(
		contexts: Array<AnyContextInstance>,
		replacements: ReadonlyArray<AnyContextInstance>,
	): void;
	unavailableContext(): ErasedContextBag;
}

/** @internal `handle`, a Context factory or instance about to be sealed, carrying the runtime. */
export function carryContextRuntime<T extends object>(handle: T, runtime: ContextRuntime): T {
	// Not enumerable: a handle's keys and its structural copies stay as they were.
	return Object.defineProperty(handle, contextRuntime, { value: runtime });
}

function carriesContextRuntime<T extends AnyContextInstance | AnyContextFactory>(
	handle: T,
): handle is T & { readonly [contextRuntime]: ContextRuntime } {
	return contextRuntime in handle;
}

/**
 * @internal The Context runtime, when `sources` has a Context to carry it. Core reaches every
 * Context operation through this, so a program that defines no Context is bundled without them.
 */
export function contextRuntimeIn(
	sources: ReadonlyArray<AnyContextInstance | AnyContextFactory>,
): ContextRuntime | undefined {
	const [first] = sources;
	return first && carriesContextRuntime(first) ? first[contextRuntime] : undefined;
}
