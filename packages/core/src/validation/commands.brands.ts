import type { DefiningOf } from "../api/context.ts";
import type { CommandConfig, CommandDefinitionData } from "../command/crust.ts";
import type { commandDefinitionInternal } from "../command/node.ts";
import type {
	DefName,
	HasClosedNames,
	IsClosedName,
	IsStaticTuple,
	IsUnion,
	KeysOfAnyBranch,
	UnknownKeysBrand,
} from "./shared.ts";

// ────────────────────────────────────────────────────────────────────────────
// Compile-time validation
// ────────────────────────────────────────────────────────────────────────────

/** Preserve configured aliases; only a genuinely absent field proves an empty set. */
export type AliasesOf<C> = C extends { readonly aliases: infer A extends ReadonlyArray<string> }
	? A
	: "aliases" extends keyof C
		? ReadonlyArray<string>
		: readonly [];

type LiteralAlias<S extends string> =
	IsUnion<S> extends true ? never : IsClosedName<S> extends true ? S : never;

// Only required slots on either side of a spread guarantee a spelling. Collect each tuple
// separately so keyof keeps only aliases present in every branch of a conditional list.
type AliasRecord<
	A extends ReadonlyArray<string>,
	Keys extends string = never,
> = A extends readonly [infer H extends string, ...infer T extends ReadonlyArray<string>]
	? AliasRecord<T, Keys | LiteralAlias<H>>
	: A extends readonly [...infer T extends ReadonlyArray<string>, infer L extends string]
		? AliasRecord<T, Keys | LiteralAlias<L>>
		: { [K in Keys]: true };

export type GuaranteedAliases<A extends ReadonlyArray<string>> = [A] extends [readonly []]
	? never
	: keyof AliasRecord<A> & string;

type RootVersionBrand<C> = "version" extends keyof C
	? { readonly FIX_ROOT_VERSION: 'Command config "version" belongs on the root Crust constructor' }
	: unknown;

/**
 * Command config checks. Names, aliases and sections are checked when the CLI runs from
 * source and by `crust build`, not here.
 */
export type LocalCommandConfigBrand<C> = RootVersionBrand<C> &
	([KeysOfAnyBranch<C>] extends [keyof CommandConfig]
		? unknown
		: UnknownKeysBrand<C, CommandConfig>);

type DefinitionAliases<D> =
	CommandDefinitionData<D> extends {
		readonly _aliases?: infer A extends ReadonlyArray<string>;
	}
		? A
		: ReadonlyArray<string>;

/** All statically known canonical and alias spellings carried by a command definition. */
export type CommandDefinitionSpellings<D> = D extends unknown
	? D extends { name: infer N extends string }
		? IsUnion<N> extends true
			? never
			: DefName<D> extends infer Name extends string
				? [Name] extends [never]
					? never
					: Name | GuaranteedAliases<DefinitionAliases<D>>
				: never
		: never
	: never;

export type ExtensionCommandDefs<E> = [E] extends [never]
	? readonly []
	: DefiningOf<E> extends {
				readonly commands?: infer Cs extends ReadonlyArray<unknown>;
		  }
		? Cs
		: readonly [];

// Fast path for the common `.add(def)`: one definition with a closed, non-union name. A
// conditional definition keeps the slow path even when its variants share a name.
export type AttachedCommandSpellings<Ds extends ReadonlyArray<unknown>> = [Ds] extends [
	readonly [
		{
			readonly name: infer N extends string;
			readonly [commandDefinitionInternal]: {
				readonly _aliases?: infer Al extends ReadonlyArray<string>;
			};
		},
	],
]
	? IsUnion<N> extends true
		? AttachedCommandSpellingsSlow<Ds>
		: IsUnion<Ds[number]> extends true
			? AttachedCommandSpellingsSlow<Ds>
			: IsClosedName<N> extends true
				? N | GuaranteedAliases<Al>
				: AttachedCommandSpellingsSlow<Ds>
	: AttachedCommandSpellingsSlow<Ds>;

// Aliases known only at runtime add no spelling: typed paths use the canonical name, and the
// other commands' paths stay checked.
type AttachedCommandSpellingsSlow<Ds extends ReadonlyArray<unknown>> = [Ds] extends [readonly []]
	? never
	: IsStaticTuple<Ds> extends true
		? HasClosedNames<Ds> extends true
			? CommandDefinitionSpellings<Ds[number]>
			: string
		: string;
