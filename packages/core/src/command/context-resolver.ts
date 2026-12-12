import { contextRuntimeIn, emptyContextBag } from "../api/context-keys.ts";
import type { ContextRuntime } from "../api/context-keys.ts";
import type {
	AnyContextFactory,
	AnyContextInstance,
	ContextBag,
	ContextValue,
} from "../api/context.ts";
import type { FlagsDef, InferFlags } from "../types.ts";

/** Validated flag values for one invocation, erased to the resolver. */
export type ValidatedFlags = InferFlags<FlagsDef>;

/** A bag of Context values by name, for sources known only at run time. */
export type ErasedContextBag = ContextBag<Record<string, ContextValue>>;

export interface ContextResolver {
	bag(sources: ReadonlyArray<AnyContextFactory | AnyContextInstance>): ErasedContextBag;
	setValidatedFlags(flags: ValidatedFlags): void;
	settle(): Promise<void>;
}

/**
 * The invocation's Context resolver: the one its Contexts carry, or, with none, one that only
 * knows the empty bag. Nothing here refers to the full resolver, so a bundler leaves it out of a
 * program that defines no Context.
 */
export function createContextResolver(
	...args: Parameters<ContextRuntime["createResolver"]>
): ContextResolver {
	const full = contextRuntimeIn(args[0])?.createResolver(...args);
	if (full) {
		return full;
	}
	// The bag of no Contexts, as the full resolver makes it: one for the invocation, allocated on first use.
	let emptyBag: ErasedContextBag | undefined;
	return {
		// A source no Context of the invocation provides is the full resolver's to reject.
		bag: (sources) =>
			contextRuntimeIn(sources)
				?.createResolver(...args)
				.bag(sources) ?? (emptyBag ??= emptyContextBag()),
		setValidatedFlags() {},
		settle: async () => {},
	};
}
