import { contextNameOf, contextSources } from "../api/context-keys.ts";
import type {
	AnyContextFactory,
	AnyContextInstance,
	ContextBag,
	ContextValue,
} from "../api/context.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import type { FlagsDef, InferFlags, InvocationIO } from "../types.ts";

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

/** Validated flag values for one invocation, erased to the resolver. */
type ValidatedFlags = InferFlags<FlagsDef>;

/** A bag of Context values by name, for sources known only at run time. */
export type ErasedContextBag = ContextBag<Record<string, ContextValue>>;

export interface ContextResolver {
	bag(sources: ReadonlyArray<AnyContextFactory | AnyContextInstance>): ErasedContextBag;
	setValidatedFlags(flags: ValidatedFlags): void;
	settle(): Promise<void>;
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

// Bag getters run under enumeration (spread, JSON.stringify, deep-equal)
// where nothing awaits the result; an early rejection must arrive pre-handled
// or it crashes the process as an unhandledRejection.
function handledRejection(reason: CrustError): Promise<never> {
	const rejection = Promise.reject(reason);
	void rejection.catch(() => {});
	return rejection;
}

let fullResolver: typeof createFullContextResolver | undefined;

/**
 * Makes the resolver available to invocations. Only `defineContext()` calls this and nothing
 * else refers to the resolver, so a bundler leaves it out of a program that defines no Context.
 * No such program can need it: a Context reaches an invocation only through `defineContext()`.
 */
export function installContextResolver(): void {
	fullResolver = createFullContextResolver;
}

/** The invocation's Context resolver: the full one once any Context has been defined. */
export function createContextResolver(
	...args: Parameters<typeof createFullContextResolver>
): ContextResolver {
	if (fullResolver) {
		return fullResolver(...args);
	}
	// The bag of no Contexts, as the full resolver makes it: one for the invocation.
	const emptyBag: ErasedContextBag = {};
	Object.defineProperty(emptyBag, contextSources, { value: Object.freeze([]) });
	Object.freeze(emptyBag);
	return {
		bag(sources) {
			const [foreign] = sources;
			if (foreign) {
				throw new Error(
					`Context "${contextNameOf(foreign)}" was defined by another copy of @crustjs/core; this copy defined none. Install a single version.`,
				);
			}
			return emptyBag;
		},
		setValidatedFlags() {},
		settle: async () => {},
	};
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
		readonly resolve: (value: ContextValue) => void;
		readonly reject: (reason?: CaughtError) => void;
		readonly waitingOn: Set<string>;
		settled: boolean;
	}

	const byName = new Map(contexts.map((context) => [context.name, context]));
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

	const makePull = (origin: Entry | null) => (name: string) => {
		const originSuffix = origin ? ` (pulled while constructing Context "${origin.name}")` : "";
		if (disposed) {
			return handledRejection(
				new CrustError(
					"DEFINITION",
					`Context "${name}" cannot be pulled from onError because invocation Contexts have already been disposed.`,
					{ subject: "context", name, reason: "context-after-disposal" },
				),
			);
		}
		const context = byName.get(name);
		if (!context) {
			return handledRejection(
				new CrustError(
					"DEFINITION",
					`No provider for Context "${name}". Add .provide(${name}(...)) to the app or an ancestor command.${originSuffix}`,
					{ subject: "context", name, reason: "missing-context" },
				),
			);
		}
		if (!constructing && !entries.has(name)) {
			return handledRejection(
				new CrustError(
					"DEFINITION",
					`Context "${name}" cannot be constructed during invocation cleanup. Read it while setting up the Context whose cleanup needs it.`,
					{ subject: "context", name, reason: "context-during-disposal" },
				),
			);
		}
		const ownsFlags = Object.keys(context.ownedFlags).length > 0;
		if (ownsFlags && !flagContexts.has(name)) {
			return handledRejection(
				new CrustError(
					"DEFINITION",
					`Context "${name}" owns flags that this command does not parse${originSuffix}. Declare it with .use(${name}) on the command that reads it.`,
					{ subject: "context", name, reason: "context-flags-not-parsed" },
				),
			);
		}
		if (validatedFlags === undefined && ownsFlags) {
			return handledRejection(
				new CrustError(
					"DEFINITION",
					`Context "${name}" owns flags and cannot be pulled before flag validation${originSuffix}. Pull it from an action or a postRun hook after a validated invocation.`,
					{ subject: "context", name, reason: "flags-before-validation" },
				),
			);
		}

		let entry = entries.get(name);
		if (!entry) {
			const deferred = Promise.withResolvers<ContextValue>();
			// Transitive cycle failures can reject an internal entry before a caller
			// observes its derived wait promise; keep the raw deferred rejection handled.
			void deferred.promise.catch(() => {});
			entry = {
				name,
				promise: deferred.promise,
				resolve: deferred.resolve,
				reject: deferred.reject,
				waitingOn: new Set(),
				settled: false,
			};
			entries.set(name, entry);
			const current = entry;
			void (async () => {
				try {
					const ownedFlags = Object.fromEntries(
						Object.keys(context.ownedFlags).map((flag) => [flag, validatedFlags?.[flag]]),
					);
					const value = await context.setup({
						stdin: io.stdin,
						stdout: io.stdout,
						stderr: io.stderr,
						signal,
						flags: ownedFlags,
						ctx: makeBag(context.use, current),
						defer(cleanup) {
							if (current.settled) {
								throw new CrustError(
									"DEFINITION",
									`Context "${name}" cannot register cleanup after its setup has finished.`,
									{ subject: "context", name, reason: "context-defer-after-setup" },
								);
							}
							disposal.defer(cleanup);
						},
					});
					registerDisposable(value, disposal, registered);
					current.resolve(value);
				} catch (error) {
					if (isFlagValidationError(error)) {
						entries.delete(name);
					}
					current.reject(error);
				} finally {
					current.settled = true;
				}
			})();
		}

		if (origin && !entry.settled) {
			const path = pathTo(entry, origin.name);
			if (path) {
				const cycle = [origin.name, ...path].map((part) => `"${part}"`).join(" -> ");
				return handledRejection(
					new CrustError("DEFINITION", `Context dependency cycle: ${cycle}`, {
						subject: "context",
						name: origin.name,
						reason: "context-cycle",
					}),
				);
			}
			origin.waitingOn.add(name);
			return entry.promise.finally(() => origin.waitingOn.delete(name));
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
				get: () => makePull(origin)(name),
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
			for (;;) {
				const pending = [...entries.values()].filter((entry) => !entry.settled);
				if (pending.length === 0) {
					constructing = false;
					return;
				}
				await Promise.allSettled(pending.map((entry) => entry.promise));
			}
		},
	};
}
