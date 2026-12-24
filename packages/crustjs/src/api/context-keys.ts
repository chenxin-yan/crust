import type { ContextResolver, ErasedContextBag } from "../command/context-resolver.ts";
import type { CommandNode } from "../command/node.ts";
import { CrustError } from "../errors.ts";
import type { InvocationIO } from "../types.ts";
import type { AnyContextFactory, AnyContextInstance } from "./context.ts";
import type { ExtensionData } from "./extension.ts";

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
		throw foreignHandle(value);
	}
	return data;
}

/** @internal */
export function foreignHandle(value: object): CrustError {
	const name =
		"contextName" in value
			? value.contextName
			: "id" in value
				? value.id
				: "name" in value
					? value.name
					: undefined;
	return new CrustError(
		"DEFINITION",
		`${typeof name === "string" ? `"${name}"` : "A value"} was defined by another copy of crustjs, or is not a Context or an Extension. Install a single version.`,
		{ reason: "foreign-handle" },
	);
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
	declaredContextFactories(factories: ReadonlyArray<AnyContextFactory>): Array<AnyContextFactory>;
	prepare(
		node: CommandNode,
		path: string,
		parent: CommandNode | undefined,
		defaults: ReadonlyArray<AnyContextInstance>,
		hookContexts: ReadonlyArray<AnyContextFactory>,
	): void;
	mergeProvideReplacements(
		contexts: Array<AnyContextInstance>,
		replacements: ReadonlyArray<AnyContextInstance>,
		node: CommandNode,
		path: string,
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

/** @internal Resolve Extension uses at placement, then reach Context preparation only through a handle. */
export function prepareContexts(
	node: CommandNode,
	path: string,
	parent: CommandNode | undefined,
	local: ReadonlyArray<ExtensionData>,
	hookContexts: ReadonlyArray<AnyContextFactory>,
	extensions: ReadonlyArray<ExtensionData>,
): void {
	if (node.usedExtensions.length > 0) {
		const demands = [...node.demands];
		for (const { id, provide } of node.usedExtensions) {
			const installed = extensions.find((extension) => extension.id === id);
			if (!installed) {
				throw new CrustError(
					"DEFINITION",
					`Command "${path}" uses Extension "${id}", which the application does not extend`,
					{ subject: "extension", name: id, reason: "missing-extension" },
				);
			}
			demands.push(...(provide ?? installed.provide));
		}
		node.demands = demands;
	}
	const defaults = local.flatMap((extension) => extension.provide);
	const runtime =
		contextRuntimeIn(node.providedContexts) ??
		contextRuntimeIn(node.demands) ??
		contextRuntimeIn(hookContexts) ??
		contextRuntimeIn(defaults) ??
		(parent && contextRuntimeIn(parent.contexts));
	runtime?.prepare(node, path, parent, defaults, hookContexts);
}
