import { isSourceRun } from "@crustjs/utils/artifacts";

import type {
	AnyContextFactory,
	AnyContextInstance,
	ContextBag,
	ContextFactory,
	ContextMap,
} from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { Extension, UseSource, UsedContexts } from "../api/extension.ts";
import type { BuilderState } from "../command/crust-types.ts";
import { defineCommand } from "../command/crust.ts";
import type {
	AnyCommandDefinition,
	ChildCommandDefinition,
	CommandBuilder,
	CommandConfig,
	CommandDefinition,
	DeferredCommand,
} from "../command/crust.ts";
import type { CommandShape } from "../command/typed-run.ts";
import type { ArgsDef, FlagsDef, MergeContext, NoKeys } from "../types.ts";
import type {
	AuthDeps,
	ClientDeps,
	ClientFlags,
	ClientOptions,
	ClientProvider,
	UnionToIntersection,
} from "./api-client.ts";
import type { ApiCommandDefinition, ApiRequest } from "./api-command.ts";
import { commandClientContext } from "./client.ts";
import type { ApiAuth, ApiClient } from "./client.ts";
import { generateCommands } from "./commands.ts";
import type { AddedCommands, ConfirmResult, GeneratedDefinition } from "./commands.ts";
import { buildCoverage, buildProblems, planCommands } from "./lint.ts";
import type { CommandPlan } from "./lint.ts";
import { operationLabel } from "./operations.ts";
import type { Operation } from "./operations.ts";
import type { OperationOverride, OverrideEntry } from "./overrides.ts";
import { createRawCommand } from "./preview.ts";
import { INDEX_FILE, indexedCommands, isSpecIndex, specDataFiles } from "./spec-data.ts";
import type { DataFile } from "./spec-data.ts";
import {
	API,
	BUILT_SPEC_FILE,
	builtFilePath,
	readBuiltFile,
	specArtifact,
	specSource,
} from "./spec-source.ts";
import type { SpecSource } from "./spec-source.ts";
import type { SpecOperationsOf, Specs } from "./typed-client.ts";

const createCommand: unique symbol = /* @__PURE__ */ Symbol("crust.apiCommand");

/** The optional raw command contribution accepted by {@link defineApi}. */
export interface ApiCommand {
	readonly [createCommand]: typeof createRawCommand;
}

/** Pass to `defineApi({ command: apiCommand, ... })` to include `api` and `api preview`. */
export const apiCommand: ApiCommand = /* @__PURE__ */ (() => ({
	[createCommand]: createRawCommand,
}))();

export interface DefineApiOptions<Id extends string = string> extends ClientOptions<Id> {
	/** Pass {@link apiCommand} to include the raw `api` command and its `preview` subcommand. */
	readonly command?: ApiCommand | undefined;
	/**
	 * The next page's request for `--paginate`, or `undefined` after the last page.
	 * Receives a copy of each successful response, so it may read the body. The next page
	 * must be http(s); off the base URL's origin it is requested without credential headers.
	 * Revisiting any earlier URL with the same method and `init` object fails instead of looping.
	 */
	readonly paginate?:
		| ((response: Response) => ApiRequest | undefined | Promise<ApiRequest | undefined>)
		| undefined;
}

type OperationIdOf<Operations> = unknown extends Operations ? string : keyof Operations & string;

/** `.override()` entries by operationId: those of the registered spec, else any. */
type Overrides<Operations, Deps extends ContextMap> = unknown extends Operations
	? { readonly [operationId: string]: OverrideEntry<Deps> }
	: { readonly [Id in keyof Operations & string]?: OverrideEntry<Deps, Operations[Id]> };

// Only Context factories feed `.auth()`. Collect spreads at the front: TypeScript
// folds fixed entries between two spreads into the array when combining `.use()` calls.
type ContextFactoriesOf<
	Us extends ReadonlyArray<unknown>,
	Acc extends ReadonlyArray<AnyContextFactory> = [],
	Tail extends ReadonlyArray<AnyContextFactory> = [],
> = Us extends readonly [infer H, ...infer T]
	? ContextFactoriesOf<T, H extends AnyContextFactory ? [...Acc, H] : Acc, Tail>
	: Us extends readonly [...infer Init, infer Last]
		? ContextFactoriesOf<Init, Acc, Last extends AnyContextFactory ? [Last, ...Tail] : Tail>
		: Us extends readonly []
			? Acc
			: [...Array<Extract<Us[number], AnyContextFactory>>, ...Acc, ...Tail];

type DefinitionDeps<D> =
	D extends CommandDefinition<infer _Name, infer _Aliases, infer _Shape, infer Deps>
		? Deps
		: NoKeys;

// Require enough evidence to retain each command's unsatisfied Contexts.
type WholeDefinition<D> =
	D extends CommandDefinition<infer _Name, infer _Aliases, infer _Shape, infer _Deps> ? D : never;

// The Contexts each definition declares, intersected, those of each definition a spread array may hold too.
type AddedDeps<Ds extends ReadonlyArray<unknown>> = [Ds[number]] extends [never]
	? NoKeys
	: UnionToIntersection<DefinitionDeps<Ds[number]>>;

type ShapeOf<D> =
	D extends CommandDefinition<infer _Name, infer _Aliases, infer Shape, infer _Deps>
		? Shape
		: never;

// A string index neither supplies nor requires any particular Context.
type Named<T> = { [K in keyof T as string extends K ? never : K]: T[K] };

// UsedContexts widens spreads. Keep the named factories and grouped reads before
// omitting the service's client: Omit alone would collapse them to the index.
type ServiceNeeds<Deps, Added, Use extends ReadonlyArray<AnyContextFactory>> = Omit<
	Named<Deps & Added & ClientDeps<Use>>,
	"api"
>;

type KnownProviders<D> =
	ShapeOf<D> extends CommandShape<
		infer _Args,
		infer _Flags,
		infer _Children,
		infer _Result,
		infer Providers
	>
		? Named<Providers>
		: NoKeys;

// Keep the scopes of generated and grouped commands on the dynamic tree. Core checks
// their Extension reads against each placement, including registrations on ancestors.
declare function operation<Us extends readonly [UseSource, ...Array<UseSource>]>(
	builder: CommandBuilder,
): ReturnType<typeof builder.use<Us>>;

// A dynamic path can name any operation. Never let a grouped command's inputs
// constrain another operation; retain only what placement checks need.
type DynamicShape<S> =
	S extends CommandShape<
		infer _Args,
		infer _Flags,
		infer Children,
		infer _Result,
		infer Providers,
		infer _Events,
		infer Needs,
		infer Scope
	>
		? CommandShape<ArgsDef, FlagsDef, Children, unknown, Providers, undefined, Needs, Scope>
		: never;

type ApiTree<
	Raw extends boolean,
	Operations,
	ClientUse extends ReadonlyArray<AnyContextFactory>,
	Dynamic extends CommandShape,
> = Record<string, CommandShape | DynamicShape<Dynamic>> &
	(Raw extends true
		? {
				readonly api: ShapeOf<
					ApiCommandDefinition<Operations, ClientDeps<ClientUse>, ClientFlags<ClientUse>>
				>;
			}
		: NoKeys);

// An added command must consume this client's auth Contexts, even if .auth() came after .add().
type CompatibleClient<Operations, ClientUse extends ReadonlyArray<AnyContextFactory>, Added> =
	{ api: ApiClient<Operations, ClientDeps<ClientUse>> } extends Pick<Added, "api" & keyof Added>
		? unknown
		: { readonly FIX_DEPENDENCY_TYPE: "Use the client of this service after its last .auth()" };

// Inferring every CommandBuilder parameter through its methods is expensive. Read
// the state once, but still require a builder: a deferred command also has _state.
// Importing BuilderFromState here exports it from a shared declaration chunk,
// making consumers' .group() results depend on a private path (TS2883).
type ServiceBuilderState<B> = B extends { readonly _state: infer S extends BuilderState }
	? B extends CommandBuilder<
			S["name"],
			S["flags"],
			S["args"],
			S["ctx"],
			S["tree"],
			S["facts"],
			S["result"],
			S["meta"]
		>
		? S
		: never
	: never;

type FactsOf<B> = ServiceBuilderState<B>["facts"];

declare function withClient<B, Client extends AnyContextInstance>(
	builder: CommandBuilder<string, NoKeys, [], NoKeys, NoKeys, FactsOf<B>>,
): ReturnType<typeof builder.provide<readonly [Client]>>;

// Model the dynamic commands as one contribution. Their reads belong to the command scope,
// not the Extension hooks: an explicit ancestor can replace a local Extension default.
type ServiceExtension<Needs extends ContextMap> = Extension<
	Needs,
	readonly [],
	NoKeys,
	readonly [CommandDefinition<string, readonly [], CommandShape, Needs>],
	never,
	NoKeys,
	NoKeys,
	typeof API
>;

declare function withService<B, Client extends AnyContextInstance, Needs extends ContextMap>(
	builder: ReturnType<typeof withClient<B, Client>>,
): ReturnType<typeof builder.extend<readonly [ServiceExtension<Needs>]>>;

// A service missing Contexts is attachable but not an executable root. Even beside a
// string index, forward every requirement without a definite provider to the parent.
type WithRequirements<Command, Missing> = keyof Missing extends never
	? Command
	: Command extends CommandDefinition<infer Name, infer Aliases, infer Shape, infer Deps>
		? CommandDefinition<Name, Aliases, Shape, Deps & Missing>
		: never;

// Operation names are dynamic. Keep the caller's own tree, flags, result and Extension facts.
// Infer the result from the service and builder alone: contextual inference from an
// enclosing .add() makes TS 5.9 and 6 compare recursive scope checks (TS2321).
type ServiceCommand<
	B,
	Tree extends object,
	Needs extends ContextMap,
	Client extends AnyContextInstance,
> =
	B extends CommandDefinition<infer Name, infer Aliases, infer _Shape, infer _Deps>
		? ServiceBuilderState<B> extends infer S extends BuilderState
			? [S] extends [never]
				? never
				: NoInfer<
						WithRequirements<
							DeferredCommand<
								Name,
								Aliases,
								CommandBuilder<
									Name,
									S["flags"],
									S["args"],
									S["ctx"],
									S["tree"] & Tree,
									FactsOf<ReturnType<typeof withService<B, Client, Needs>>>,
									S["result"],
									S["meta"]
								>
							>,
							Omit<Needs, keyof KnownProviders<B>>
						>
					>
			: never
		: never;

// Apply the same .extend() check as an authored command: local providers are
// final, but an explicit ancestor can replace an Extension default. Keep the
// tuple readonly so CheckLocal rejects mismatches even with strictFunctionTypes off.
declare function registerService<B, Needs extends ContextMap>(
	builder: CommandBuilder<string, NoKeys, [], NoKeys, NoKeys, FactsOf<B>>,
): typeof builder.extend<readonly [ServiceExtension<Needs>]>;

type CheckLocal<B, Needs extends ContextMap> =
	ReturnType<typeof registerService<B, Needs>> extends (extension: ServiceExtension<Needs>) => void
		? B
		: {
				readonly FIX_DEPENDENCY_TYPE: "The supplied Contexts must match the service's dependencies";
			};

type ServiceRoot<B, Needs extends ContextMap, Providers = KnownProviders<B>> = [
	FactsOf<B>,
] extends [never]
	? never
	: "api" extends keyof Providers
		? { readonly FIX_DUPLICATE_CONTEXT: "This service supplies api; remove the other api provider" }
		: B extends ChildCommandDefinition
			? CheckLocal<B, Pick<Needs, keyof Needs & keyof Providers>>
			: Providers extends Needs
				? B
				: {
						readonly FIX_MISSING_DEPENDENCY: "Supply a compatible provider for each required Context on the entry-only service builder";
					};

/** A service, its client Context and the standalone Extension. Each chain method returns a new handle. */
export interface Api<
	Operations = unknown,
	Deps extends ContextMap = { api: ApiClient<Operations> },
	// The Contexts of the `.add()`ed commands, which the generated commands do not `.use()`.
	Added extends ContextMap = NoKeys,
	// The Context factories `.use()` so far: what `.auth()` reads.
	AuthUse extends ReadonlyArray<AnyContextFactory> = [],
	// Those the last `.auth()` reads: the client's dependencies.
	ClientUse extends ReadonlyArray<AnyContextFactory> = [],
	Raw extends boolean = false,
	Dynamic extends CommandShape = never,
> {
	/** Standalone client and optional raw command, without generated or added commands. */
	readonly extension: Extension<
		{ api: ApiClient<Operations, ClientDeps<ClientUse>> } & ClientDeps<ClientUse>,
		ClientProvider<Operations, ClientUse>,
		NoKeys,
		Raw extends true
			? readonly [ApiCommandDefinition<Operations, ClientDeps<ClientUse>, ClientFlags<ClientUse>>]
			: readonly [],
		never,
		NoKeys,
		NoKeys,
		typeof API
	>;
	/**
	 * The `api` Context: `.use(acme.client)` in a command, then `await ctx.api`. Each `.auth()` makes
	 * a new one: use the same handle as the service command or standalone Extension.
	 */
	readonly client: ContextFactory<
		"api",
		void,
		ApiClient<Operations, ClientDeps<ClientUse>>,
		NoKeys,
		ClientDeps<ClientUse>,
		ClientFlags<ClientUse>
	>;
	/**
	 * Build an application command for this service, with a command per operation and the
	 * commands put in each group by `.add()`. The spec is read when the command expands.
	 * Pass a builder to configure the entry command before this terminal step.
	 */
	command<const Name extends string, const Meta extends CommandConfig | undefined = undefined>(
		name: Name & CompatibleClient<Operations, ClientUse, Added>,
		meta?: Parameters<typeof defineCommand<Name, Meta>>[1],
	): ServiceCommand<
		ReturnType<typeof defineCommand<Name, Meta>>,
		ApiTree<Raw, Operations, ClientUse, Dynamic>,
		ServiceNeeds<Deps, Added, AuthUse>,
		ReturnType<this["client"]>
	>;
	command<const B extends AnyCommandDefinition>(
		builder: B &
			ServiceRoot<B, ServiceNeeds<Deps, Added, AuthUse>> &
			CompatibleClient<Operations, ClientUse, Added & DefinitionDeps<B>>,
	): ServiceCommand<
		B,
		ApiTree<Raw, Operations, ClientUse, Dynamic>,
		ServiceNeeds<Deps, Added, AuthUse>,
		ReturnType<this["client"]>
	>;
	/** Context factories or Extensions every generated command `.use()`s, which types `ctx` in the callbacks after it. */
	use<const Us extends readonly [UseSource, ...Array<UseSource>]>(
		...sources: Us
	): Api<
		Operations,
		MergeContext<Deps, UsedContexts<Us>>,
		Added,
		ContextFactoriesOf<Us, AuthUse>,
		ClientUse,
		Raw,
		Dynamic | ShapeOf<ReturnType<typeof operation<Us>>>
	>;
	/**
	 * Sends credentials with requests: `auth` runs at most once per invocation, on the first request
	 * that sends them, and reads the Contexts of the Context factories `.use()`d before it, which
	 * become the client's dependencies. Not those of an Extension, such as `confirm`: the client is a
	 * Context, and a Context's `.use()` takes only factories. Replaces the previous `auth`, with a new
	 * `client`; without `.auth()`, requests carry no credentials.
	 */
	auth(
		auth: ApiAuth<AuthDeps<AuthUse>>,
	): Api<
		Operations,
		Omit<Deps, "api"> & { api: ApiClient<Operations, ClientDeps<AuthUse>> },
		Added,
		AuthUse,
		AuthUse,
		Raw,
		Dynamic
	>;
	/**
	 * Asks to confirm an operation's `confirm` message before its request: resolving to nothing (or
	 * `true`) confirms it; resolving to `false`, or throwing, declines it, and nothing is sent.
	 */
	onConfirm(
		handler: (ctx: ContextBag<Deps>, message: string) => ConfirmResult | Promise<ConfirmResult>,
	): Api<Operations, Deps, Added, AuthUse, ClientUse, Raw, Dynamic>;
	/** The override for every operation, synchronous and pure; replaces the previous rule. */
	each(
		rule: (
			operation: Operation & { readonly id: OperationIdOf<Operations> },
		) => OperationOverride<Deps> | undefined,
	): Api<Operations, Deps, Added, AuthUse, ClientUse, Raw, Dynamic>;
	/** Overrides by operationId, whose fields replace the rule's; an entry for the same operationId replaces the previous one's fields. */
	override(
		entries: Overrides<Operations, Deps>,
	): Api<Operations, Deps, Added, AuthUse, ClientUse, Raw, Dynamic>;
	/** Puts the app's own commands in a group path, such as `"dns records"` (`""` is the root), creating the group when no operation maps to it. */
	add<const Ds extends ReadonlyArray<ChildCommandDefinition>>(
		group: string,
		...definitions: Ds & { readonly [I in keyof Ds]: WholeDefinition<Ds[I]> }
	): Api<
		Operations,
		Deps,
		Added & AddedDeps<Ds>,
		AuthUse,
		ClientUse,
		Raw,
		Dynamic | ShapeOf<Ds[number]>
	>;
}

/**
 * A handle as the chain builds it at run time, which tracks none of the types `Api` declares. The
 * callbacks are stored with an erased `ctx`: each generated command passes them its own, which has
 * every Context `Deps` lists, since it `.use()`s the client and the same sources.
 */
interface ApiHandle {
	readonly extension: Extract<UseSource, { readonly id: string }>;
	readonly client: ApiState["client"];
	command(root: string | CommandBuilder, meta?: CommandConfig): AnyCommandDefinition;
	use(...sources: ReadonlyArray<UseSource>): ApiHandle;
	auth(auth: ApiAuth): ApiHandle;
	onConfirm(onConfirm: NonNullable<ApiState["onConfirm"]>): ApiHandle;
	each(each: NonNullable<ApiState["each"]>): ApiHandle;
	override(entries: ApiState["override"]): ApiHandle;
	add(group: string, ...definitions: ReadonlyArray<GeneratedDefinition>): ApiHandle;
}

/** The configuration a handle's chain adds. */
interface ApiState {
	/** The `api` Context: the last `.auth()`'s, else one without auth. */
	readonly client: ContextFactory<"api", void, ApiClient>;
	readonly sources: ReadonlyArray<UseSource>;
	readonly onConfirm?: (ctx: ContextBag, message: string) => ConfirmResult | Promise<ConfirmResult>;
	readonly each?: (operation: Operation) => OperationOverride | undefined;
	readonly override: Readonly<Record<string, OverrideEntry>>;
	readonly added: ReadonlyArray<AddedCommands>;
}

/** What every handle of one `defineApi()` call shares. */
interface ApiBase extends SpecSource {
	readonly paginate?: DefineApiOptions["paginate"];
	readonly command?: ApiCommand | undefined;
}

// Without strictNullChecks, undefined also matches the command contribution overload.
/** Define a service from a pinned OpenAPI document. Pass `command: apiCommand` for raw requests. */
export function defineApi<const Id extends string = never>(
	options: DefineApiOptions<Id> & { readonly command: undefined },
): Api<SpecOperationsOf<Specs, Id>>;
export function defineApi<const Id extends string = never>(
	options: DefineApiOptions<Id> & { readonly command: ApiCommand },
): Api<
	SpecOperationsOf<Specs, Id>,
	{ api: ApiClient<SpecOperationsOf<Specs, Id>> },
	NoKeys,
	[],
	[],
	true
>;
export function defineApi<const Id extends string = never>(
	options: DefineApiOptions<Id>,
): Api<SpecOperationsOf<Specs, Id>>;
export function defineApi(options: DefineApiOptions): ApiHandle {
	const source = specSource(options, "defineApi");
	return createApi(
		{ ...source, paginate: options.paginate, command: options.command },
		{
			client: commandClientContext(source),
			sources: [],
			override: {},
			added: [],
		},
	);
}

// Untyped, like the `defineApi` implementation; its overload and `Api`'s methods add the types.
function createApi(base: ApiBase, state: ApiState): ApiHandle {
	const mapping = {
		each: state.each,
		override: state.override,
		hasConfirmHandler: state.onConfirm !== undefined,
		hasPaginate: base.paginate !== undefined,
	};
	let planned: ReturnType<typeof planCommands> | undefined;
	const plan = () =>
		(planned ??= planCommands({
			spec: base.document(),
			...mapping,
			added: Object.fromEntries(
				Map.groupBy(state.added, ({ group }) => group)
					.entries()
					.map(([group, adds]) => [
						group,
						adds.flatMap(({ definitions }) => definitions.map(({ name }) => name)),
					]),
			),
			extensionCommands: base.command ? ["api"] : [],
		}));
	// An operation with a problem is never built: the CLI works without it.
	const built = (): Array<CommandPlan> => {
		const { diagnostics, commands } = plan();
		const failed = new Set(diagnostics.map(({ operationId }) => operationId));
		return commands.filter(({ op }) => !failed.has(op.id));
	};
	// An operation without an operationId can still be listed by METHOD and path.
	const unavailable = (): Map<string, string> => {
		const codes = new Map<string, string>();
		for (const { method, path, code } of plan().diagnostics) {
			if (method === undefined || path === undefined) {
				continue;
			}
			const label = operationLabel(method, path);
			if (!codes.has(label)) {
				codes.set(label, code);
			}
		}
		return codes;
	};
	const options = {
		client: state.client,
		sources: state.sources,
		onConfirm: state.onConfirm,
		baseUrl: base.baseUrl,
		paginate: base.paginate,
	};
	// A built CLI's data files, each read once. A command plans only the operations it runs, which
	// plan as from the whole spec: the plan of one does not depend on the others.
	const dataFiles = new Map<string, DataFile>();
	const dataFile = (file: string): DataFile => {
		let data = dataFiles.get(file);
		if (data === undefined) {
			const spec = file === BUILT_SPEC_FILE ? base.document() : readBuiltFile(base.id, file);
			const mismatch = (operationId: string) =>
				new Error(
					`api: the OpenAPI data "${file}" has no operation "${operationId}": its "${base.id}" directory comes from another build. Ship the one \`crust build\` wrote with this CLI.`,
				);
			const plansById = (operationIds: ReadonlyArray<string>) =>
				new Map(
					planCommands({ spec, ...mapping }, new Set(operationIds)).commands.map((each) => [
						each.op.id,
						each,
					]),
				);
			const planOf = (byId: ReadonlyMap<string, CommandPlan>, operationId: string) => {
				const found = byId.get(operationId);
				if (found === undefined) {
					throw mismatch(operationId);
				}
				return found;
			};
			data = {
				spec,
				plans: (operationIds) => {
					const byId = plansById(operationIds);
					return operationIds.map((operationId) => planOf(byId, operationId));
				},
				plan: (operationId) => planOf(plansById([operationId]), operationId),
			};
			dataFiles.set(file, data);
		}
		return data;
	};
	// The declarations and Extension belong to this service, not to a placement. Keep the
	// standalone Extension separate: it supplies a default client and ships only the document.
	const assemble = () => {
		const raw = base.command?.[createCommand](options, base.document, unavailable);
		const generate = { ...options, register: raw?.register };
		let extension = apiExtension(base, raw, { plan, built, added: state.added });
		if (!base.isUrl || isSourceRun()) {
			return {
				extension,
				commands: generateCommands(built(), state.added, { ...generate, spec: base.document() }),
			};
		}
		try {
			const index = readBuiltFile(base.id, INDEX_FILE);
			if (!isSpecIndex(index)) {
				throw new Error(
					`api: the OpenAPI data "${builtFilePath(base.id, INDEX_FILE)}" is not an index this version of crustjs/openapi reads. Run \`crust build\`, and ship its "${base.id}" directory with the CLI.`,
				);
			}
			return { extension, commands: indexedCommands(index, state.added, generate, dataFile) };
		} catch (error) {
			const failure = Error.isError(error) ? error : new Error(String(error), { cause: error });
			// Preserve the data error even when routing fails before setup for a missing command.
			extension = extension
				.setup(() => {
					throw failure;
				})
				.onError((routingError, ctx) => {
					if (routingError === failure) {
						return undefined;
					}
					if (Error.isError(routingError)) {
						// Defined, not assigned: a DOMException's `message` is a getter on its prototype, which an
						// own property shadows.
						try {
							Object.defineProperty(routingError, "message", {
								value: failure.message,
								writable: true,
								configurable: true,
							});
						} catch {
							// A frozen error takes no property: a selected Renderer prints its own message, and
							// without one the printer below still shows why.
						}
					}
					return () => ctx.stderr(`Error: ${failure.message}`);
				});

			return { extension, commands: [] };
		}
	};
	let application: ReturnType<typeof assemble> | undefined;
	const standalone = () =>
		apiExtension(
			base,
			base.command?.[createCommand](options, base.document, () => new Map()),
		).provide(state.client());
	let extension: ReturnType<typeof standalone> | undefined;
	return Object.freeze({
		get extension() {
			return (extension ??= standalone());
		},
		client: state.client,
		command(root: string | CommandBuilder, meta?: CommandConfig) {
			const builder: CommandBuilder =
				typeof root === "string" ? defineCommand(root, meta ?? {}) : root;
			return builder.provide(state.client()).defer((command) => {
				const service = (application ??= assemble());
				return command.extend(service.extension).add(...service.commands);
			});
		},
		use: (...sources: ReadonlyArray<UseSource>) =>
			createApi(base, { ...state, sources: [...state.sources, ...sources] }),
		auth: (auth: ApiAuth) =>
			createApi(base, {
				...state,
				client: commandClientContext(
					base,
					auth,
					// As a Context's `.use()`, the client's takes Context factories only, not Extensions.
					state.sources.filter((source) => "contextName" in source),
				),
			}),
		onConfirm: (onConfirm: NonNullable<ApiState["onConfirm"]>) =>
			createApi(base, { ...state, onConfirm }),
		each: (each: NonNullable<ApiState["each"]>) => createApi(base, { ...state, each }),
		override: (entries: Readonly<Record<string, OverrideEntry>>) =>
			createApi(base, {
				...state,
				override: Object.fromEntries([
					...Object.entries(state.override),
					...Object.entries(entries).map(([id, entry]): [string, OverrideEntry] => [
						id,
						Object.hasOwn(state.override, id) ? { ...state.override[id], ...entry } : { ...entry },
					]),
				]),
			}),
		add: (group: string, ...definitions: ReadonlyArray<GeneratedDefinition>) =>
			createApi(base, { ...state, added: [...state.added, { group, definitions }] }),
	});
}

/** Both entry modes ship a file spec. Only a service command validates and ships a command index. */
function apiExtension(
	base: ApiBase,
	raw: ReturnType<typeof createRawCommand> | undefined,
	generated?: {
		readonly plan: () => ReturnType<typeof planCommands>;
		readonly built: () => ReadonlyArray<CommandPlan>;
		readonly added: ReadonlyArray<AddedCommands>;
	},
) {
	const root = defineExtension(API);
	const extension = raw ? root.add(raw.command).preRun(raw.preRun) : root;
	// `crust build` runs build hooks from source. A built bundle can drop spec slicing.
	if (typeof __CRUST_BUILT__ === "undefined") {
		return extension.build(({ scope, stderr }) => {
			if (generated !== undefined) {
				const plan = generated.plan();
				const problem = buildProblems(plan.diagnostics);
				if (problem !== undefined) {
					throw new Error(problem);
				}
				stderr(`OpenAPI · ${scope.path.join(" ")}: ${buildCoverage(base.document(), plan)}`);
			}
			if (!base.isUrl) {
				return [];
			}
			const { id } = base;
			const spec = specArtifact(base);
			const files =
				generated === undefined
					? new Map<string, string>()
					: specDataFiles(base.document(), spec.content, generated.built(), generated.added);
			return [spec, ...[...files].map(([path, content]) => ({ path: `${id}/${path}`, content }))];
		});
	}
	return extension;
}
