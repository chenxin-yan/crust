import { isPlainObject } from "@crustjs/utils/json";

import { contextNameOf, contextSources } from "../api/context-keys.ts";
import type { ContextRuntime } from "../api/context-keys.ts";
import type { AnyContextFactory, AnyContextInstance, ContextValue } from "../api/context.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError, DefinitionErrorReason } from "../errors.ts";
import type { FlagDef, FlagsDef, InvocationIO } from "../types.ts";
import type { ContextResolver, ErasedContextBag, ValidatedFlags } from "./context-resolver.ts";
import { registerFlag } from "./node.ts";
import type { CommandNode } from "./node.ts";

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

// Invocation replacements follow the prepared providers.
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
						report: io.report,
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
		// Adapters see only the effective providers actually consumed, in provider
		// order (not .use() order). Avoid scanning the whole scope for ordinary reads.
		let visible: ReadonlyArray<AnyContextFactory | AnyContextInstance> | undefined;
		Object.defineProperty(bag, contextSources, {
			get: () =>
				(visible ??= Object.freeze(
					origin ? [...sources] : contexts.filter(({ name }) => Object.hasOwn(bag, name)),
				)),
		});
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

/** Each name in a command's input has a single definition, including dependencies above an `.of()` cut. */
function matchesInput(node: CommandNode, name: string, owned: FlagsDef): boolean {
	const flags = node.flagContexts.get(name) ?? [];
	return (
		flags.length === Object.keys(owned).length &&
		flags.every((flag) => {
			const parsed = node.effectiveFlags[flag];
			const def = owned[flag];
			return parsed !== undefined && def !== undefined && sameFlag(parsed, def);
		})
	);
}

function installContextFlags(
	node: CommandNode,
	factories: ReadonlyArray<AnyContextFactory>,
	path: string,
): void {
	const owners = new Map<string, ReadonlyArray<string>>();
	node.flagContexts = owners;
	for (const { contextName: name, ownedFlags } of declaredContextFactories(factories)) {
		if (owners.has(name)) {
			if (typeof __CRUST_BUILT__ === "undefined" && !matchesInput(node, name, ownedFlags)) {
				throw contextError(
					name,
					"context-flags-not-parsed",
					`Same-name Contexts on command "${path}" must own the same flags. Use the same factory for Context "${name}" in every .use().`,
				);
			}
			continue;
		}
		const entries = Object.entries(ownedFlags);
		for (const [flag, def] of entries) {
			registerFlag(node, flag, def, "owned", `Context "${name}"`, path);
		}
		owners.set(
			name,
			entries.map(([flag]) => flag),
		);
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

function checkDuplicateProviders(
	instances: ReadonlyArray<AnyContextInstance>,
	path: string,
	tier: string,
): void {
	const seen = new Set<string>();
	for (const { name } of instances) {
		if (seen.has(name)) {
			throw contextError(
				name,
				"duplicate-owner",
				`Context "${name}" has multiple providers in ${tier} on command "${path}". Supply it only once at this scope.`,
			);
		}
		seen.add(name);
	}
}

/**
 * Validate the selected graph, not the order in which it was assembled. Reachable providers
 * must also be able to read all their flags. Check unused providers where they are introduced:
 * a descendant can shadow a dependency without using the inherited provider.
 */
function validateProviders(
	node: CommandNode,
	path: string,
	providers: ReadonlyMap<string, AnyContextInstance>,
	introduced: ReadonlyArray<AnyContextInstance>,
): void {
	const checked = new Set<string>();
	const visiting = new Set<string>();
	const visit = (factory: AnyContextFactory, consumed: boolean): void => {
		const name = factory.contextName;
		const provider = providers.get(name);
		if (!provider) {
			throw contextError(
				name,
				"missing-context",
				`No provider for Context "${name}" on command "${path}". Add .provide(${name}(...)) to this command or an ancestor.`,
			);
		}
		// Each same-name declaration must agree with the provider, even in a shared graph.
		if (provider.factory !== factory && !sameFlags(factory.ownedFlags, provider.ownedFlags)) {
			throw contextError(
				name,
				"context-flags-not-parsed",
				`Context "${name}" provided to command "${node.meta.name}" does not own the same flags as the Context "${name}" it declares with .use(). A provider of another factory must own exactly the declared flags: change the declared Context, or provide the same factory (for example its .of()). Command path: "${path}".`,
			);
		}
		if (checked.has(name)) {
			return;
		}
		if (visiting.has(name)) {
			const cycle = [...visiting, name].map((part) => `"${part}"`).join(" -> ");
			throw contextError(
				name,
				"context-cycle",
				`Context dependency cycle on command "${path}": ${cycle}`,
			);
		}
		if (consumed && !matchesInput(node, name, provider.ownedFlags)) {
			throw contextError(
				name,
				"context-flags-not-parsed",
				`Context "${name}", used by a replacement provider on command "${path}", owns flags the command does not parse. Declare it with .use(${name}) too, or provide the declared Context's own factory.`,
			);
		}
		visiting.add(name);
		for (const dependency of provider.use) {
			visit(dependency, consumed);
		}
		visiting.delete(name);
		checked.add(name);
	};

	// Always visit consumers first: a shared dependency must pass the stricter flag check.
	for (const demand of node.demands) {
		visit("contextName" in demand ? demand : demand.factory, true);
	}
	for (const factory of node.hookContexts ?? []) {
		visit(factory, true);
	}
	for (const provider of introduced) {
		visit(provider.factory, false);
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
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkContextSectionTitles(node, path, instances);
	}
	const sections = instances.flatMap((instance) => instance.sections);
	node.meta.sections = [...(node.meta.sections ?? []), ...sections];
}

/** Resolve one placement against its prepared parent. Explicit bindings always outrank defaults. */
const prepare: ContextRuntime["prepare"] = (node, path, parent, defaults, hookContexts) => {
	const local = node.providedContexts;
	if (
		parent &&
		local.length === 0 &&
		defaults.length === 0 &&
		node.demands.length === 0 &&
		hookContexts.length === 0
	) {
		// No change in supply and no reads. Descendants can still consume the prepared scope.
		node.contexts = parent.contexts;
		if (parent.contextDefaults) {
			node.contextDefaults = parent.contextDefaults;
		}
		return;
	}
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkDuplicateProviders(local, path, ".provide()");
		checkDuplicateProviders(defaults, path, "Extension defaults");
	}
	const providers = providersByName(parent?.contexts ?? []);
	const defaultNames = new Set(parent?.contextDefaults);
	for (const instance of defaults) {
		if (!providers.has(instance.name) || defaultNames.has(instance.name)) {
			providers.delete(instance.name);
			providers.set(instance.name, instance);
			defaultNames.add(instance.name);
		}
	}
	for (const instance of local) {
		// Move a shadowing provider to its actual position in the effective order.
		providers.delete(instance.name);
		providers.set(instance.name, instance);
		defaultNames.delete(instance.name);
	}
	node.contexts = [...providers.values()];
	node.contextDefaults = defaultNames;
	node.hookContexts = hookContexts;
	const factories = node.demands.map((demand) =>
		"contextName" in demand ? demand : demand.factory,
	);
	factories.push(...hookContexts);
	installContextFlags(node, factories, path);
	const introduced = [...defaults.filter((instance) => defaultNames.has(instance.name)), ...local];
	if (typeof __CRUST_BUILT__ === "undefined") {
		validateProviders(node, path, providers, introduced);
	}
	applyNodeContextSections(node, path, introduced);
};

/** Invocation overrides are not visible to build validation, so check them in built CLIs too. */
const mergeProvideReplacements: ContextRuntime["mergeProvideReplacements"] = (
	contexts,
	replacements,
	node,
	path,
) => {
	checkDuplicateProviders(replacements, path, "the provide option");
	const providers = providersByName(contexts);
	for (const replacement of replacements) {
		const replaced = providers.get(replacement.name);
		if (replaced && !sameFlags(replaced.ownedFlags, replacement.ownedFlags)) {
			throw contextError(
				replacement.name,
				"context-flags-not-parsed",
				`Context "${replacement.name}" given to the provide option does not own the same flags as the Context "${replacement.name}" it replaces on command "${path}": pass the same factory (for example its .of()).`,
			);
		}
		providers.delete(replacement.name);
		providers.set(replacement.name, replacement);
	}
	// An override is supplied to the invocation, not declared on the selected command.
	// Check its graph only if an action or hook actually depends on it here.
	validateProviders(node, path, providers, []);
	contexts.splice(0, contexts.length, ...providers.values());
};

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
	declaredContextFactories,
	prepare,
	mergeProvideReplacements,
	unavailableContext,
};
