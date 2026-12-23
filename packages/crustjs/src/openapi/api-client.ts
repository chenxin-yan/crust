import type {
	AnyContextFactory,
	ContextFactory,
	ContextInstance,
	ContextMap,
} from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { Extension, UsedContexts, UseSource } from "../api/extension.ts";
import type { FlagsDef, InputFlags, NoKeys } from "../types.ts";
import type { OpenApiSpec } from "./api-command.ts";
import { apiClientContext } from "./client.ts";
import type { ApiAuth, ApiClient } from "./client.ts";
import { API, specArtifact, specSource } from "./spec-source.ts";
import type { SpecOperationsOf, Specs } from "./typed-client.ts";

export interface ClientOptions<Id extends string = string> {
	/** The http: or https: URL request paths resolve against, e.g. `https://api.example.com/v1`. */
	readonly baseUrl: string;
	/**
	 * Sends every request instead of the global `fetch`: the first, each redirect and each next page
	 * separately, with `redirect: "manual"` where the client follows redirects itself, and the
	 * `auth` headers already set, so the app can add its own retry, proxy or logging. A 401 is
	 * still retried once after `auth` refreshes. Send credentials through `auth`: headers this
	 * function adds itself also go to the other origins redirects and next pages lead to.
	 */
	readonly fetch?: ((input: URL, init: RequestInit) => Promise<Response>) | undefined;
	/**
	 * The pinned OpenAPI document: a `file:` URL, such as
	 * `new URL("./acme.openapi.jsonc", import.meta.url)`, read when a command first needs it, with
	 * comments and trailing commas allowed; or the document as an object, kept in memory. `crust build`
	 * copies a URL's document into the build as plain JSON, so it stays out of the bundle.
	 */
	readonly spec: URL | OpenApiSpec;
	/**
	 * The registered spec in `Specs` that types `call()`, needed only when several are registered,
	 * and the directory `crust build` writes a URL's document to. Default: `"openapi"`.
	 */
	readonly id?: Id | undefined;
}

export type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
	value: infer I,
) => void
	? I
	: never;

type FactoryContexts<F> = F extends AnyContextFactory ? UsedContexts<[F]> : never;

// The Contexts of `Fs`: those of each factory a spread array may hold, as the client declares them all.
export type ClientDeps<Fs extends ReadonlyArray<AnyContextFactory>> = [Fs[number]] extends [never]
	? NoKeys
	: UnionToIntersection<FactoryContexts<Fs[number]>> extends infer Deps extends ContextMap
		? Deps
		: NoKeys;

// The host must provide every possible factory, but `auth` sees only the selected tuple.
// Keep fixed entries on either side of a spread; the spread itself may be empty.
export type AuthDeps<
	Fs extends ReadonlyArray<AnyContextFactory>,
	Acc = NoKeys,
> = Fs extends readonly [infer Head, ...infer Rest extends ReadonlyArray<AnyContextFactory>]
	? AuthDeps<Rest, Acc & FactoryContexts<Head>>
	: Fs extends readonly [...infer Rest extends ReadonlyArray<AnyContextFactory>, infer Last]
		? AuthDeps<Rest, Acc & FactoryContexts<Last>>
		: Acc & Partial<ClientDeps<Fs>>;

// A consumer parses the factory's own flags and those of its setup dependencies.
// An erased factory can contribute arbitrary flags.
type FactoryFlags<F> =
	F extends ContextFactory<
		infer _Name,
		infer _Options,
		infer _Value,
		infer _Own,
		infer _Deps,
		infer Used
	>
		? Used
		: FlagsDef;

// A spread can be empty. Distribute over tuple alternatives so `keyof` keeps only
// flags installed in every branch, including fixed entries after a spread.
type FixedFlags<Fs extends ReadonlyArray<unknown>, Acc = NoKeys> = Fs extends readonly [
	infer Head,
	...infer Rest,
]
	? FixedFlags<Rest, Acc & FactoryFlags<Head>>
	: Fs extends readonly [...infer Rest, infer Last]
		? FixedFlags<Rest, Acc & FactoryFlags<Last>>
		: Acc;

// Preserve a fixed record's explicit properties beside its string index. For
// alternatives, keep the union if flattening it would admit invalid empty input.
type BranchInput<F> = F extends FlagsDef ? InputFlags<F> : never;
type SharedFlags<
	F extends FlagsDef,
	Shared extends FlagsDef = Pick<F, keyof F>,
> = string extends keyof F
	? F
	: NoKeys extends InputFlags<Shared>
		? NoKeys extends BranchInput<F>
			? Shared
			: F
		: Shared;

// A widened array can be empty or contain any of its element types. Combine
// alternative definitions per key, not by intersecting incompatible values.
type FlagKeys<F> = F extends unknown ? keyof F : never;
type FlagAt<F, K> = F extends unknown ? F[K & keyof F] : never;

type SelectFlags<F extends FlagsDef, Possible, Keys = FlagKeys<Possible>> = string extends Keys
	? F & FlagsDef
	: F & { [K in Exclude<Keys & string, keyof F>]?: FlagAt<Possible, K> };

export type ClientFlags<Fs extends ReadonlyArray<AnyContextFactory>> =
	FixedFlags<Fs> extends infer Fixed extends FlagsDef
		? SelectFlags<SharedFlags<Fixed>, FactoryFlags<Fs[number]>>
		: NoKeys;

export type ClientProvider<
	Operations,
	ClientUse extends ReadonlyArray<AnyContextFactory>,
> = readonly [
	ContextInstance<
		"api",
		ApiClient<Operations, ClientDeps<ClientUse>>,
		NoKeys,
		ClientDeps<ClientUse>,
		ClientFlags<ClientUse>
	>,
];

// Keep the callback outside the conditional so `bearerAuth` infers its Contexts from `use`.
// A nonempty dependency list requires both options, even with explicit type arguments.
export type ApiClientOptions<
	Id extends string = string,
	Use extends ReadonlyArray<AnyContextFactory> = [],
> = ClientOptions<Id> & {
	/** Context factories whose values `auth` reads. Provide their instances on the command. */
	readonly use?: Use | undefined;
	/** Credentials for the base origin, resolved on the first authenticated request per invocation. */
	readonly auth?: ApiAuth<AuthDeps<Use>> | undefined;
} & ([Use] extends [readonly []] ? NoKeys : { readonly use: Use; readonly auth: object });

/**
 * Install just the `api` Context and ship its pinned spec, without generating commands or
 * adding a raw `api` command. Pass the same Extension to `.extend(client)` on the application
 * and `.use(client)` on commands that read `await ctx.api`.
 */
export function apiClient<
	const Id extends string = never,
	const Use extends ReadonlyArray<AnyContextFactory> = [],
>(
	options: ApiClientOptions<Id, Use>,
): Extension<
	ClientDeps<Use>,
	ClientProvider<SpecOperationsOf<Specs, Id>, Use>,
	NoKeys,
	readonly [],
	never,
	NoKeys,
	NoKeys,
	typeof API
>;
export function apiClient(
	options: ClientOptions & {
		readonly use?: ReadonlyArray<AnyContextFactory> | undefined;
		readonly auth?: ApiAuth | undefined;
	},
): UseSource {
	const source = specSource(options, "apiClient");
	const client = apiClientContext(source, options.auth, options.use);
	const extension = defineExtension(API).provide(client());
	// Build hooks run from source. A built CLI only needs the reader.
	return typeof __CRUST_BUILT__ === "undefined" && source.isUrl
		? extension.build(() => [specArtifact(source)])
		: extension;
}
