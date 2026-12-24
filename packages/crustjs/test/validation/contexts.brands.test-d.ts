import type { ContextInstance, ContextMap, ContextValue } from "../../src/api/context.ts";
import type {
	ValidateContextDeps,
	ValidateContextNames,
	ValidateDeclaredDeps,
} from "../../src/validation/contexts.brands.ts";
import type { Equal, Expect } from "../support/helpers.ts";
type Inst<Name extends string, Deps extends ContextMap = {}> = ContextInstance<
	Name,
	unknown,
	{},
	Deps
>;
type ValueInst<Name extends string, Value> = ContextInstance<Name, Value>;
type NameBrandOf<T> = Extract<keyof T, "FIX_DUPLICATE_CONTEXT">;

// compile-time Context validation
{
	// brands an unsatisfied dependency and accepts same-batch providers
	type Missing = ValidateContextDeps<{}, readonly [Inst<"db", { config: string }>]>;
	type _missing = Expect<
		Equal<
			Missing[0]["FIX_MISSING_DEPENDENCY"],
			'Context "db" uses Context "config" which is not provided on this command path'
		>
	>;
	type Providers = readonly [Inst<"db", { config: string }>, ValueInst<"config", string>];
	type Satisfied = ValidateContextDeps<{}, Providers>;
	type _satisfied = Expect<Equal<Satisfied, Providers>>;
}
{
	// brands a same-name provider whose value type mismatches the declared dependency
	type Consumer = ContextInstance<"db", unknown, {}, { config: { url: string } }>;

	type Mismatch = ValidateContextDeps<{}, readonly [Consumer, ValueInst<"config", number>]>;
	type _mismatch = Expect<
		Equal<
			Mismatch[0]["FIX_DEPENDENCY_TYPE"],
			'Context "db" uses Context "config" whose provided value does not satisfy the declared dependency type'
		>
	>;

	type Satisfied = ValidateContextDeps<
		{},
		readonly [Consumer, ValueInst<"config", { url: string; extra: boolean }>]
	>;
	type _satisfied = Expect<Equal<Extract<keyof Satisfied[0], "FIX_DEPENDENCY_TYPE">, never>>;

	// Earlier-call providers are checked through the accumulated Ctx values.
	type CtxMismatch = ValidateContextDeps<{ config: number }, readonly [Consumer]>;
	type _ctx = Expect<
		Equal<Extract<keyof CtxMismatch[0], "FIX_DEPENDENCY_TYPE">, "FIX_DEPENDENCY_TYPE">
	>;

	// any-valued providers and widened registries opt out.
	type AnyValue = ValidateContextDeps<{}, readonly [Consumer, ValueInst<"config", any>]>;
	type _any = Expect<Equal<Extract<keyof AnyValue[0], "FIX_DEPENDENCY_TYPE">, never>>;
	type Widened = ValidateContextDeps<Record<string, ContextValue>, readonly [Consumer]>;
	type _widened = Expect<Equal<Extract<keyof Widened[0], "FIX_DEPENDENCY_TYPE">, never>>;

	// A broad-named provider may satisfy the name, but its value type is still evidence.
	type StringConsumer = ContextInstance<"consumer", string, {}, { db: string }>;
	type BroadMismatch = ValidateContextDeps<Record<string, number>, readonly [StringConsumer]>;
	type _broadMismatch = Expect<
		Equal<Extract<keyof BroadMismatch[0], "FIX_DEPENDENCY_TYPE">, "FIX_DEPENDENCY_TYPE">
	>;
	type BroadSatisfied = ValidateContextDeps<Record<string, string>, readonly [StringConsumer]>;
	type _broadSatisfied = Expect<
		Equal<Extract<keyof BroadSatisfied[0], "FIX_DEPENDENCY_TYPE">, never>
	>;

	// A known literal provider retains its value evidence beside an unknown index signature.
	type MixedMismatch = ValidateContextDeps<
		Omit<Record<string, ContextValue>, "db"> & { db: number },
		readonly [StringConsumer]
	>;
	type _mixedMismatch = Expect<
		Equal<Extract<keyof MixedMismatch[0], "FIX_DEPENDENCY_TYPE">, "FIX_DEPENDENCY_TYPE">
	>;
	type MixedSatisfied = ValidateContextDeps<
		Omit<Record<string, ContextValue>, "db"> & { db: string },
		readonly [StringConsumer]
	>;
	type _mixedSatisfied = Expect<
		Equal<Extract<keyof MixedSatisfied[0], "FIX_DEPENDENCY_TYPE">, never>
	>;
}

{
	// opts widened instance dependency maps out of the missing-dependency brand
	type WidenedDeps = ValidateContextDeps<{}, readonly [Inst<"db", any>]>;
	type _widened = Expect<Equal<Extract<keyof WidenedDeps[0], "FIX_MISSING_DEPENDENCY">, never>>;

	type IndexedDeps = ValidateContextDeps<{}, readonly [Inst<"db", Record<string, ContextValue>>]>;
	type _indexed = Expect<Equal<Extract<keyof IndexedDeps[0], "FIX_MISSING_DEPENDENCY">, never>>;
}

{
	// brands sealed-unit dependencies and opts widened contracts out
	type Missing = ValidateDeclaredDeps<{}, readonly [{ readonly _deps?: { db: string } }]>;
	type _missing = Expect<
		Equal<
			Missing[0]["FIX_MISSING_DEPENDENCY"],
			'Context "db" is not provided: .provide() it on an ancestor, or .extend() the Extension that provides it'
		>
	>;
	type Named = ValidateDeclaredDeps<
		{},
		readonly [{ readonly name: "version"; readonly _deps?: { db: string } }]
	>;
	type _named = Expect<
		Equal<
			Named[0]["FIX_MISSING_DEPENDENCY"],
			'Context "db" needed by "version" is not provided: .provide() it on an ancestor, or .extend() the Extension that provides it'
		>
	>;
	type Broad = ValidateDeclaredDeps<
		{},
		readonly [{ readonly _deps?: Record<string, ContextValue> }]
	>;
	type _broad = Expect<Equal<Extract<keyof Broad[0], "FIX_MISSING_DEPENDENCY">, never>>;
}

{
	// brands a name already provided in an earlier call
	type Result = ValidateContextNames<{ db: number }, readonly [Inst<"db">]>;
	type _check = Expect<
		Equal<
			Result[0]["FIX_DUPLICATE_CONTEXT"],
			'Context "db" is already provided on this command path'
		>
	>;
}

{
	// brands both occurrences of a same-call duplicate
	type Result = ValidateContextNames<{}, readonly [Inst<"db">, Inst<"db">]>;
	type _first = Expect<
		Equal<
			Result[0]["FIX_DUPLICATE_CONTEXT"],
			'Context "db" is already provided on this command path'
		>
	>;
	type _second = Expect<
		Equal<
			Result[1]["FIX_DUPLICATE_CONTEXT"],
			'Context "db" is already provided on this command path'
		>
	>;
}

{
	// accepts distinct names
	type Result = ValidateContextNames<{ db: number }, readonly [Inst<"cache">, Inst<"auth">]>;
	type _first = Expect<Equal<NameBrandOf<Result[0]>, never>>;
	type _second = Expect<Equal<NameBrandOf<Result[1]>, never>>;
}

{
	// opts widened names and registries out
	type WidenedName = ValidateContextNames<{ db: number }, readonly [Inst<string>]>;
	type _name = Expect<Equal<NameBrandOf<WidenedName[0]>, never>>;

	type WidenedRegistry = ValidateContextNames<Record<string, ContextValue>, readonly [Inst<"db">]>;
	type _registry = Expect<Equal<NameBrandOf<WidenedRegistry[0]>, never>>;
}
