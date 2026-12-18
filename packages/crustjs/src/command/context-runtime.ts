import { isPlainObject } from "@crustjs/utils/json";

import { contextNameOf, contextSources } from "../api/context-keys.ts";
import type { ContextRuntime } from "../api/context-keys.ts";
import type { AnyContextFactory, AnyContextInstance, ContextValue } from "../api/context.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError, DefinitionErrorReason } from "../errors.ts";
import type { FlagDef, FlagsDef, InvocationIO } from "../types.ts";
import type { ContextResolver, ErasedContextBag, ValidatedFlags } from "./context-resolver.ts";
import type { ExtensionProvider } from "./extensions-install.ts";
import { cloneFlagRegistry, registerFlag } from "./node.ts";
import type { CommandContext, CommandNode } from "./node.ts";

function isDisposableValue(value: ContextValue): value is Disposable | AsyncDisposable {
	if (value === null || (typeof value !== "object" && typeof value !== "function")) {
		return false;
	}
	// SAFETY: structural property probe on an object; both properties are checked below.
	const candidate = value as Partial<Disposable & AsyncDisposable>;
	return (
		typeof candidate[Symbol.asyncDispose] === "function" ||
		typeof candidate[Symbol.dispose] === "function"
	);
}

function registerDisposable(
	value: ContextValue,
	disposal: AsyncDisposableStack,
	registered: WeakSet<object>,
): void {
	if (!isDisposableValue(value) || registered.has(value)) {
		return;
	}
	// Marked only on actual registration: a bare value returned first must not
	// block disposal when a later setup decorates the same object and returns it.
	registered.add(value);
	disposal.use(value);
}

function isFlagValidationError(error: CaughtError): boolean {
	// Setups may wrap the pull rejection (e.g. new Error("...", { cause })); walk
	// the cause chain so the retry-after-validation marker survives wrapping.
	// A throwing `cause` getter must not escape: this runs while settling the
	// entry, and an escape would leave the promise pending for every puller.
	try {
		const seen = new Set<unknown>();
		// SAFETY: structural probe of an arbitrary thrown value; the getter is protected by this try block.
		for (
			let e = error;
			e !== null && e !== undefined && !seen.has(e);
			e = (e as Partial<{ cause: unknown }>).cause
		) {
			seen.add(e);
			if (
				e instanceof CrustError &&
				e.code === "DEFINITION" &&
				e.details?.reason === "flags-before-validation"
			) {
				return true;
			}
		}
		return false;
	} catch {
		return false;
	}
}

function contextError(name: string, reason: DefinitionErrorReason, message: string) {
	return new CrustError("DEFINITION", message, { subject: "context", name, reason });
}

// Bag getters run under enumeration (spread, JSON.stringify, deep-equal)
// where nothing awaits the result; an early rejection must arrive pre-handled
// or it crashes the process as an unhandledRejection.
function rejectContext(
	name: string,
	reason: DefinitionErrorReason,
	message: string,
): Promise<never> {
	const rejection = Promise.reject(contextError(name, reason, message));
	void rejection.catch(() => {});
	return rejection;
}

function afterDisposal(name: string): Promise<never> {
	return rejectContext(
		name,
		"context-after-disposal",
		`Context "${name}" cannot be pulled from onError because invocation Contexts have already been disposed.`,
	);
}

// The last provider of each name wins, both at registration and when a Context is pulled.
function providersByName(contexts: ReadonlyArray<AnyContextInstance>) {
	const providers = new Map<string, AnyContextInstance>();
	for (const instance of contexts) {
		providers.set(instance.name, instance);
	}
	return providers;
}

/** Internal lazy invocation container. Public consumers receive scoped Context bags. */
function createFullContextResolver(
	contexts: ReadonlyArray<AnyContextInstance>,
	// Names of the Contexts whose owned flags the invoked command parses.
	flagContexts: ReadonlyMap<string, ReadonlyArray<string>>,
	io: InvocationIO,
	disposal: AsyncDisposableStack,
	signal: AbortSignal,
): ContextResolver {
	interface Entry {
		readonly name: string;
		readonly promise: Promise<ContextValue>;
		readonly waitingOn: Set<string>;
		settled: boolean;
	}

	let byName: Map<string, AnyContextInstance> | undefined;
	const entries = new Map<string, Entry>();
	const registered = new WeakSet<object>();
	let validatedFlags: ValidatedFlags | undefined;
	// Construction closes when settle() finds no in-flight setup; existing entries
	// stay readable until the disposal marker below flips `disposed`.
	let constructing = true;
	let disposed = false;
	// Registered first so it runs last (LIFO): the flag flips only after every
	// Context value has been disposed. onError hooks receiving the same frozen
	// context object then get a clear rejection instead of a resurrected value.
	disposal.defer(() => {
		disposed = true;
	});

	const pathTo = (
		from: Entry,
		target: string,
		visited = new Set<string>(),
	): Array<string> | undefined => {
		if (from.name === target) {
			return [from.name];
		}
		if (visited.has(from.name)) {
			return undefined;
		}
		visited.add(from.name);
		for (const name of from.waitingOn) {
			const next = entries.get(name);
			if (!next) {
				continue;
			}
			const path = pathTo(next, target, visited);
			if (path) {
				return [from.name, ...path];
			}
		}
		return undefined;
	};

	const pull = (origin: Entry | null, name: string) => {
		if (disposed) {
			return afterDisposal(name);
		}
		let entry = entries.get(name);
		if (!entry) {
			const originSuffix = origin ? ` (pulled while constructing Context "${origin.name}")` : "";
			byName ??= providersByName(contexts);
			const context = byName.get(name);
			if (!context) {
				return rejectContext(
					name,
					"missing-context",
					`No provider for Context "${name}". Add .provide(${name}(...)) to the app or an ancestor command.${originSuffix}`,
				);
			}
			if (!constructing) {
				return rejectContext(
					name,
					"context-during-disposal",
					`Context "${name}" cannot be constructed during invocation cleanup. Read it while setting up the Context whose cleanup needs it.`,
				);
			}
			const keys = Object.keys(context.ownedFlags);
			if (keys.length > 0 && !flagContexts.has(name)) {
				return rejectContext(
					name,
					"context-flags-not-parsed",
					`Context "${name}" owns flags that this command does not parse${originSuffix}. Declare it with .use(${name}) on the command that reads it.`,
				);
			}
			if (validatedFlags === undefined && keys.length > 0) {
				return rejectContext(
					name,
					"flags-before-validation",
					`Context "${name}" owns flags and cannot be pulled before flag validation${originSuffix}. Pull it from an action or a postRun hook after a validated invocation.`,
				);
			}

			const deferred = Promise.withResolvers<ContextValue>();
			// Getters return this promise itself, and a cycle failure or a getter read without
			// awaiting (a spread `ctx`) can leave it unobserved; keep its rejection handled.
			void deferred.promise.catch(() => {});
			entry = {
				name,
				promise: deferred.promise,
				waitingOn: new Set(),
				settled: false,
			};
			entries.set(name, entry);
			const current = entry;
			void (async () => {
				try {
					const ownedFlags = Object.fromEntries(keys.map((flag) => [flag, validatedFlags?.[flag]]));
					const value = await context.setup({
						stdin: io.stdin,
						stdout: io.stdout,
						stderr: io.stderr,
						signal,
						flags: ownedFlags,
						ctx: makeBag(context.use, current),
						defer(cleanup) {
							if (current.settled) {
								throw contextError(
									name,
									"context-defer-after-setup",
									`Context "${name}" cannot register cleanup after its setup has finished.`,
								);
							}
							disposal.defer(cleanup);
						},
					});
					registerDisposable(value, disposal, registered);
					deferred.resolve(value);
				} catch (error) {
					if (isFlagValidationError(error)) {
						entries.delete(name);
					}
					deferred.reject(error);
				} finally {
					current.settled = true;
				}
			})();
		}

		if (origin && !entry.settled) {
			const path = pathTo(entry, origin.name);
			if (path) {
				const cycle = [origin.name, ...path].map((part) => `"${part}"`).join(" -> ");
				return rejectContext(origin.name, "context-cycle", `Context dependency cycle: ${cycle}`);
			}
			origin.waitingOn.add(name);
			// Return the handled original: a derived `.finally()` promise would reject unhandled when
			// a setup reads the getter (a spread) without awaiting it.
			const stopWaiting = () => origin.waitingOn.delete(name);
			void entry.promise.then(stopWaiting, stopWaiting);
		}
		return entry.promise;
	};

	let emptyBag: ErasedContextBag | undefined;
	const makeBag = (
		sources: ReadonlyArray<AnyContextFactory | AnyContextInstance>,
		origin: Entry | null,
	): ErasedContextBag => {
		// The bag of no Contexts holds nothing, so one serves the whole invocation. It is not shared
		// between invocations: `ctx` can key a WeakMap of one run's state.
		if (sources.length === 0 && emptyBag) {
			return emptyBag;
		}
		const bag: ErasedContextBag = {};
		const add = (source: AnyContextFactory | AnyContextInstance): void => {
			const name = contextNameOf(source);
			if (Object.hasOwn(bag, name)) {
				return;
			}
			Object.defineProperty(bag, name, {
				enumerable: true,
				get: () => pull(origin, name),
			});
			// A setup reads its dependencies' closure, so its bag follows the source's own declared
			// graph: a provided .of() double cuts the *instance* use list, and a transitive read must
			// fail loud (missing-context) instead of yielding undefined. An action or a hook reads
			// only the Contexts it names, so its bag holds no more than those.
			if (origin) {
				for (const dependency of source.use) {
					add(dependency);
				}
			}
		};
		for (const source of sources) {
			add(source);
		}
		Object.defineProperty(bag, contextSources, { value: Object.freeze([...sources]) });
		Object.freeze(bag);
		if (sources.length === 0) {
			emptyBag = bag;
		}
		return bag;
	};

	return {
		bag: (sources) => makeBag(sources, null),
		setValidatedFlags(flags: ValidatedFlags): void {
			validatedFlags = flags;
		},
		// Structured teardown: a rejected sibling pull must not abandon an in-flight
		// setup past disposal — a late value would register on a disposed stack and
		// leak. A running setup can start new pulls, so loop until quiescent.
		// This is the drain boundary (single call site: dispatch()'s finally). The
		// close is synchronous with the quiescent check so no fire-and-forget pull
		// can start a setup between it and the disposal scope exit.
		async settle(): Promise<void> {
			while (entries.size > 0) {
				const pending = [...entries.values()].filter((entry) => !entry.settled);
				if (pending.length === 0) {
					break;
				}
				await Promise.allSettled(pending.map((entry) => entry.promise));
			}
			constructing = false;
		},
	};
}

/** Check only declared availability; setup, callback values, and cycles belong to invocation. */
function validateContextAvailability(
	contexts: ReadonlyArray<AnyContextInstance>,
	sources: ReadonlyArray<AnyContextInstance | AnyContextFactory>,
): void {
	const providers = providersByName(contexts);
	const visited = new Set<AnyContextInstance | AnyContextFactory>();
	const visit = (source: AnyContextInstance | AnyContextFactory): void => {
		if (visited.has(source)) {
			return;
		}
		visited.add(source);
		const name = contextNameOf(source);
		const provider = providers.get(name);
		if (!provider) {
			throw contextError(name, "missing-context", `No provider for Context "${name}"`);
		}
		// A demanded factory needs what its provider's setup uses: nothing for an `.of()` value.
		for (const dependency of ("contextName" in source ? provider : source).use) {
			visit(dependency);
		}
	};
	for (const source of sources) {
		visit(source);
	}
}

/** The factories `demands` declare: a demanded instance (an Extension's provided Context) declares its own. */
function demandedFactories(demands: CommandNode["demands"]): Array<AnyContextFactory> {
	return demands.map((demand) => ("contextName" in demand ? demand : demand.factory));
}

/** Declared factories and their dependencies, transitively, each once. */
function declaredContextFactories(
	factories: ReadonlyArray<AnyContextFactory>,
): Array<AnyContextFactory> {
	const visited = new Set<AnyContextFactory>();
	const visit = (list: ReadonlyArray<AnyContextFactory>): void => {
		for (const factory of list) {
			if (visited.has(factory)) {
				continue;
			}
			visited.add(factory);
			visit(factory.use);
		}
	};
	visit(factories);
	return [...visited];
}

/** Names of the Contexts whose flags {@link installContextFlags} installs for `factories`. */
function declaredContextNames(factories: ReadonlyArray<AnyContextFactory>): Set<string> {
	return new Set(declaredContextFactories(factories).map((factory) => factory.contextName));
}

// Attach each owner's flags immediately so a collision in the same call names that owner.
function registerContextFlags(
	node: CommandNode,
	owners: Map<string, ReadonlyArray<string>>,
	name: string,
	flags: ReadonlyArray<[string, FlagDef]>,
): void {
	for (const [flag, def] of flags) {
		registerFlag(node, flag, def, "owned", `Context "${name}"`);
	}
	owners.set(name, [...(owners.get(name) ?? []), ...flags.map(([flag]) => flag)]);
	node.flagContexts = owners;
}

/**
 * Register the owned flags of each declared Context and, transitively, of the Contexts its setup
 * uses: what the types know. A flag a same-name declaration or provider already installed is
 * shared; {@link checkProvidedContextFlags} requires every declaration to equal the provider.
 */
function installContextFlags(node: CommandNode, factories: ReadonlyArray<AnyContextFactory>): void {
	// The map may be shared with other nodes: copy it once, on the first change.
	let flagContexts: Map<string, ReadonlyArray<string>> | undefined;
	for (const { contextName, ownedFlags } of declaredContextFactories(factories)) {
		const installed = node.flagContexts.get(contextName) ?? [];
		const added = Object.entries(ownedFlags).filter(([flag]) => !installed.includes(flag));
		if (added.length === 0) {
			continue;
		}
		flagContexts ??= new Map(node.flagContexts);
		registerContextFlags(node, flagContexts, contextName, added);
	}
}

// Frozen flag definitions compare structurally; functions and class instances by identity.
// A nested default or choice is read by key: `Object.entries` would allocate a pair per key and runs up to twice as slow under Bun on this preparation path.
function sameDefinition(a: unknown, b: unknown): boolean {
	// `Object.is` as well: a `NaN` default is the same definition as itself.
	if (a === b || Object.is(a, b)) {
		return true;
	}
	if (Array.isArray(a)) {
		return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameDefinition(v, b[i]));
	}
	if (!isPlainObject(a) || !isPlainObject(b)) {
		return false;
	}
	// A key holding `undefined` is an absent key: a definition accepts either.
	const keys = Object.keys(a).filter((key) => a[key] !== undefined);
	return (
		keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length &&
		keys.every((key) => sameDefinition(a[key], b[key]))
	);
}

function sameFlag(a: FlagDef, b: FlagDef): boolean {
	const { schema: schemaA, ...restA } = a;
	const { schema: schemaB, ...restB } = b;
	return schemaA === schemaB && sameDefinition(restA, restB);
}

// The same flag names with equal definitions; a schema, even a plain object, by identity.
function sameFlags(a: FlagsDef, b: FlagsDef): boolean {
	const entries = Object.entries(a);
	return (
		entries.length === Object.keys(b).length &&
		entries.every(([name, def]) => {
			const other = Object.hasOwn(b, name) ? b[name] : undefined;
			return other !== undefined && sameFlag(def, other);
		})
	);
}

/**
 * Once `node`'s providers are final, for the `declared` Contexts (with their dependencies): the
 * installed definition of each declared flag, possibly shared with a same-name Context installed
 * earlier, must equal the declared one; a provider of another factory must own exactly the flags
 * of each same-name declaration; and the Contexts such a provider uses must own only flags `node`
 * parses.
 */
function checkProvidedContextFlags(
	node: CommandNode,
	declared: ReadonlyArray<AnyContextFactory>,
): void {
	if (declared.length === 0) {
		return;
	}
	const providers = new Map<string, AnyContextInstance>();
	for (const { instance } of node.contexts) {
		providers.set(instance.name, instance);
	}
	const factories = declaredContextFactories(declared);
	const visited = new Set(factories.map((factory) => factory.contextName));
	const replacementDependencies: Array<AnyContextFactory> = [];
	for (const factory of factories) {
		const name = factory.contextName;
		for (const [flag, def] of Object.entries(factory.ownedFlags)) {
			const parsed = node.ownedFlags[flag];
			if (parsed !== undefined && sameFlag(parsed, def)) {
				continue;
			}
			throw contextError(
				name,
				"context-flags-not-parsed",
				`Flag "${flag}" that command "${node.meta.name}" parses for Context "${name}" differs from the definition of the Context "${name}" it declares with .use(). Same-name Contexts on one command must own the same flags: change the declared Context, or use the same factory.`,
			);
		}
		const provider = providers.get(name);
		if (!provider || provider.factory === factory) {
			continue;
		}
		if (!sameFlags(factory.ownedFlags, provider.ownedFlags)) {
			throw contextError(
				name,
				"context-flags-not-parsed",
				`Context "${name}" provided to command "${node.meta.name}" does not own the same flags as the Context "${name}" it declares with .use(). A provider of another factory must own exactly the declared flags: change the declared Context, or provide the same factory (for example its .of()).`,
			);
		}
		replacementDependencies.push(...provider.use);
	}
	// An array visits entries pushed while iterating, so dependencies are followed transitively.
	for (const { contextName: name } of replacementDependencies) {
		if (visited.has(name)) {
			continue;
		}
		visited.add(name);
		const provider = providers.get(name);
		if (!provider) {
			continue;
		}
		const installed = node.flagContexts.get(name) ?? [];
		const unparsed = Object.keys(provider.ownedFlags).find((flag) => !installed.includes(flag));
		if (unparsed !== undefined) {
			throw contextError(
				name,
				"context-flags-not-parsed",
				`Context "${name}", used by a replacement provider on command "${node.meta.name}", owns flag "${unparsed}", which the command does not parse. Declare it with .use(${name}) too, or provide the declared Context's own factory.`,
			);
		}
		replacementDependencies.push(...provider.use);
	}
}

function checkContextSectionTitles(
	node: CommandNode,
	path: string,
	effective: ReadonlyArray<AnyContextInstance>,
): void {
	const titles = new Set((node.meta.sections ?? []).map(({ title }) => title));
	for (const instance of effective) {
		for (const { title } of instance.sections) {
			if (titles.has(title)) {
				throw contextError(
					instance.name,
					"duplicate-section",
					`Context "${instance.name}" section "${title}" duplicates a section on command "${path}"`,
				);
			}
		}
		// One Context may repeat its own titles, like a command's static sections.
		for (const { title } of instance.sections) {
			titles.add(title);
		}
	}
}

/** Merge the effective provided Contexts' sections into one node's documentation. */
function applyNodeContextSections(
	node: CommandNode,
	path: string,
	instances: ReadonlyArray<AnyContextInstance>,
): void {
	if (!instances.some((instance) => instance.sections.length > 0)) {
		return;
	}
	const effective = [...providersByName(instances).values()];
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkContextSectionTitles(node, path, effective);
	}
	// An override without sections can shadow the only provider that had any.
	const sections = effective.flatMap((instance) => instance.sections);
	if (sections.length > 0) {
		node.meta.sections = [...(node.meta.sections ?? []), ...sections];
	}
}

/**
 * Context instances whose sections document `node`: its own providers. The
 * prepared root's Contexts are exactly its own and the Extensions' providers, in
 * resolution order, so the provider that wins a name also supplies its sections.
 */
function sectionContextsFor(node: CommandNode, isRoot: boolean): ReadonlyArray<AnyContextInstance> {
	return isRoot ? node.contexts.map(({ instance }) => instance) : node.providedContexts;
}

/**
 * A copy of `parent`, the root or its `.add()`-time state, with Extension
 * providers installed. Context resolution is last-write-wins, as the types infer:
 * each provider follows the root Contexts provided before its Extension's last
 * `.extend()` and precedes later ones, so a command's own `.provide()` always wins.
 * Their owned flags precede the parent's flags.
 */
function installExtensionProviders(
	parent: CommandNode,
	providers: ReadonlyArray<ExtensionProvider>,
): CommandNode {
	// Root Contexts only append, so `parent`'s are a prefix of the final root's, and
	// positions never decrease along the final Extension list.
	const contexts: Array<CommandContext> = [];
	let next = 0;
	for (const { instance, position, extension } of providers) {
		for (const context of parent.contexts.slice(next, position)) {
			contexts.push(context);
		}
		next = position;
		contexts.push({ instance, extension });
	}
	for (const context of parent.contexts.slice(next)) {
		contexts.push(context);
	}
	// Accumulated per name: a same-name parent provider's flags stay installed beside these.
	const flagContexts = new Map<string, ReadonlyArray<string>>();
	for (const [name, flags] of [
		...providers.map(({ instance }) => [instance.name, Object.keys(instance.ownedFlags)] as const),
		...parent.flagContexts,
	]) {
		if (flags.length > 0) {
			flagContexts.set(name, [...(flagContexts.get(name) ?? []), ...flags]);
		}
	}
	const node: CommandNode = {
		...parent,
		localFlags: {},
		ownedFlags: {},
		flagContexts,
		effectiveFlags: {},
		flagSpellings: new Map(),
		contexts,
	};
	for (const { instance } of providers) {
		for (const [name, def] of Object.entries(instance.ownedFlags)) {
			registerFlag(node, name, def, "owned");
		}
	}
	for (const [name, def] of Object.entries(parent.effectiveFlags)) {
		registerFlag(node, name, def, Object.hasOwn(parent.localFlags, name) ? "local" : "owned");
	}
	return node;
}

/** `.provide(...instances)` on `source`, whose copy with the instances as Contexts is `cloned`. */
function provideContext(
	source: CommandNode,
	cloned: CommandNode,
	instances: ReadonlyArray<AnyContextInstance>,
): void {
	// The new instances are themselves available. Only their dependencies need a lookup.
	if (instances.some((instance) => instance.use.length > 0)) {
		validateContextAvailability(
			[
				// Applied only at preparation, but already available to this node.
				...source.extensions.flatMap(({ extension }) => extension.provide),
				...cloned.contexts.map(({ instance }) => instance),
			],
			instances,
		);
	}
	let declared: Set<string> | undefined;
	// Shared with the source builder: copied once, on the first change.
	let flagContexts: Map<string, ReadonlyArray<string>> | undefined;
	for (const instance of instances) {
		const flags = Object.entries(instance.ownedFlags);
		if (flags.length === 0) {
			continue;
		}
		declared ??= declaredContextNames([
			...source.inheritedDemands,
			...demandedFactories(source.demands),
		]);
		// Fulfilling a `.use()` demand of this command or an inline ancestor shares the flags it
		// installed; preparation checks that the provider owns exactly those.
		if (declared.has(instance.name)) {
			continue;
		}
		if (!flagContexts) {
			Object.assign(cloned, cloneFlagRegistry(source));
			flagContexts = new Map(source.flagContexts);
		}
		registerContextFlags(cloned, flagContexts, instance.name, flags);
	}
}

/** Appends the `provide` option's instances to `contexts`: the resolver takes the last of a name. */
function mergeProvideReplacements(
	contexts: Array<AnyContextInstance>,
	replacements: ReadonlyArray<AnyContextInstance>,
): void {
	for (const replacement of replacements) {
		const replaced = contexts.findLast(({ name }) => name === replacement.name);
		// Its setup receives the flags parsed for the Context it replaces.
		if (replaced && !sameFlags(replaced.ownedFlags, replacement.ownedFlags)) {
			throw contextError(
				replacement.name,
				"context-flags-not-parsed",
				`Context "${replacement.name}" given to the provide option does not own the same flags as the Context "${replacement.name}" it replaces: pass the same factory (for example its .of()).`,
			);
		}
		contexts.push(replacement);
	}
}

/** The bag an `onError` hook gets for a failure before dispatch: every Context in it rejects. */
function unavailableContext(): ErasedContextBag {
	return new Proxy(
		{},
		{
			get: (_, property) =>
				property === "then" || typeof property === "symbol" ? undefined : afterDisposal(property),
		},
	);
}

/** @internal The one Context runtime, which `defineContext()` puts on every handle it makes. */
export const contextRuntime: ContextRuntime = {
	createResolver: createFullContextResolver,
	validateAvailability: validateContextAvailability,
	declaredContextFactories,
	demandedFactories,
	installFlags(node, demands) {
		installContextFlags(node, demandedFactories(demands));
	},
	provide: provideContext,
	checkProvidedFlags(node, inheritedDemands, demands, hookContexts) {
		// A definition check. Tested here as well as at the call: this object refers to the
		// method either way, and only an empty one lets a build drop the check.
		if (typeof __CRUST_BUILT__ === "undefined") {
			checkProvidedContextFlags(node, [
				...inheritedDemands,
				...demandedFactories(demands),
				...hookContexts,
			]);
		}
	},
	installExtensionProviders,
	applyNodeContextSections(node, path, isRoot) {
		applyNodeContextSections(node, path, sectionContextsFor(node, isRoot));
	},
	mergeProvideReplacements,
	unavailableContext,
};
