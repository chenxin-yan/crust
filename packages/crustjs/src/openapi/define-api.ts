import { artifactPath, isSourceRun } from "@crustjs/utils/artifacts";
import { isPlainObject, isStringArray } from "@crustjs/utils/json";
import { isUrl } from "@crustjs/utils/url";

import type {
	AnyContextFactory,
	ContextBag,
	ContextFactory,
	ContextInstance,
	ContextMap,
} from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { Extension, ExtensionContext, UseSource, UsedContexts } from "../api/extension.ts";
import type { ChildCommandDefinition, CommandDefinition } from "../command/crust.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import type { CommandShape } from "../command/typed-run.ts";
import { CrustError } from "../errors.ts";
import type { FlagsDef, MergeContext, NoKeys } from "../types.ts";
import { createApiCommand } from "./api-command.ts";
import type { ApiCommandDefinition, ApiRequest, OpenApiSpec, SpecDocument } from "./api-command.ts";
import { apiClientContext } from "./client.ts";
import type { ApiAuth, ApiClient } from "./client.ts";
import { generateCommands, operationRequest } from "./commands.ts";
import type { AddedCommands, ConfirmResult, GeneratedDefinition } from "./commands.ts";
import { buildProblems, planCommands } from "./lint.ts";
import type { CommandPlan } from "./lint.ts";
import { operationLabel, operations } from "./operations.ts";
import type { Operation } from "./operations.ts";
import type { OperationOverride, OverrideEntry } from "./overrides.ts";
import { createPreviewCommand } from "./preview.ts";
import type { GeneratedPreview } from "./preview.ts";
import { givenJson } from "./schema.ts";
import {
	INDEX_FILE,
	indexedCommands,
	isPlannedCommand,
	isSpecIndex,
	missingCommands,
	specDataFiles,
} from "./spec-data.ts";
import type { DataFile, SpecIndex } from "./spec-data.ts";
import { BUILT_SPEC_FILE, builtFilePath, readBuiltFile, readSpec } from "./spec-source.ts";
import type { SpecOperationsOf, Specs } from "./typed-client.ts";

const API = "crust:openapi";

export interface DefineApiOptions<Id extends string = string> {
	/** The http: or https: URL request paths resolve against, e.g. `https://api.example.com/v1`. */
	readonly baseUrl: string;
	/**
	 * Sends every request instead of the global `fetch`: the first, each redirect and each next page
	 * separately, with `redirect: "manual"` where the client follows redirects itself, and the
	 * `.auth()` headers already set, so the app can add
	 * its own retry, proxy or logging. A 401 is still retried once after `.auth()` refreshes. Send
	 * credentials through `.auth()`: headers this function adds itself also go to the other origins
	 * redirects and next pages lead to.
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

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
	value: infer I,
) => void
	? I
	: never;

// The Context factories among `.use()` sources, a spread array's too: a Context's own `.use()` takes only those, so they are all `.auth()` can read.
type ContextFactoriesOf<
	Us extends ReadonlyArray<unknown>,
	Acc extends ReadonlyArray<AnyContextFactory> = [],
> = Us extends readonly [infer H, ...infer T]
	? ContextFactoriesOf<T, H extends AnyContextFactory ? [...Acc, H] : Acc>
	: Us extends readonly []
		? Acc
		: [...Acc, ...Array<Extract<Us[number], AnyContextFactory>>];

type FactoryContexts<F> = F extends AnyContextFactory ? UsedContexts<[F]> : never;

// The Contexts of `Fs`: those of each factory a spread array may hold, as the client declares them all.
type ClientDeps<Fs extends ReadonlyArray<AnyContextFactory>> = [Fs[number]] extends [never]
	? NoKeys
	: UnionToIntersection<FactoryContexts<Fs[number]>> extends infer Deps extends ContextMap
		? Deps
		: NoKeys;

// The flags a factory's `.use()` installs, from its data.
type FactoryFlags<F> = F extends { readonly _useFlags?: infer Flags extends FlagsDef }
	? Flags
	: never;

// The flags a command that uses the client parses: those each factory of `Fs` owns, transitively, a spread array's too.
type ClientFlags<Fs extends ReadonlyArray<AnyContextFactory>> = [Fs[number]] extends [never]
	? NoKeys
	: UnionToIntersection<FactoryFlags<Fs[number]>> extends infer Flags extends FlagsDef
		? Flags
		: NoKeys;

type DefinitionDeps<D> =
	D extends CommandDefinition<infer _Name, infer _Aliases, infer _Shape, infer Deps>
		? Deps
		: NoKeys;

// A definition whose name, aliases, shape and Contexts are all known: an erased definition, or one
// without `.as()`, is `never`, as its Contexts `AddedDeps` cannot read and `commands` would claim its `.as()`.
type WholeDefinition<D> =
	D extends CommandDefinition<infer _Name, infer _Aliases, infer _Shape, infer _Deps> ? D : never;

// The Contexts each definition declares, intersected, those of each definition a spread array may hold too.
type AddedDeps<Ds extends ReadonlyArray<unknown>> = [Ds[number]] extends [never]
	? NoKeys
	: UnionToIntersection<DefinitionDeps<Ds[number]>>;

/**
 * What {@link defineApi} returns: the Extension to register, the client Context commands use, and
 * the commands generated from the spec's operations. Every chain method returns a new frozen handle.
 */
export interface Api<
	Operations = unknown,
	Deps extends ContextMap = { api: ApiClient<Operations> },
	// The Contexts of the `.add()`ed commands, which the generated commands do not `.use()`.
	Added extends ContextMap = NoKeys,
	// The Context factories `.use()` so far: what `.auth()` reads.
	AuthUse extends ReadonlyArray<AnyContextFactory> = [],
	// Those the last `.auth()` reads: the client's dependencies.
	ClientUse extends ReadonlyArray<AnyContextFactory> = [],
> {
	/** Contributes the `api` command and provides the `api` Context; pass it to `.extend()`. */
	readonly extension: Extension<
		{ api: ApiClient<Operations, ClientDeps<ClientUse>> } & ClientDeps<ClientUse>,
		readonly [
			ContextInstance<
				"api",
				ApiClient<Operations, ClientDeps<ClientUse>>,
				NoKeys,
				ClientDeps<ClientUse>,
				ClientFlags<ClientUse>
			>,
		],
		NoKeys,
		readonly [ApiCommandDefinition<Operations, ClientDeps<ClientUse>, ClientFlags<ClientUse>>],
		never,
		NoKeys,
		NoKeys,
		typeof API
	>;
	/**
	 * The `api` Context: `.use(acme.client)` in a command, then `await ctx.api`. Each `.auth()` makes
	 * a new one: take it from the handle whose `extension` the app extends, or from one before it
	 * after the same `.auth()`.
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
	 * A command per operation, in its group, with the commands `.add()` put there: the root
	 * commands and the top-level groups, to pass to `.add()`. An operation with a problem is left
	 * out, and `crust build` fails for one that needs a decision. Reads the spec.
	 */
	readonly commands: ReadonlyArray<
		CommandDefinition<string, ReadonlyArray<string>, CommandShape, MergeContext<Deps, Added>>
	>;
	/** Context factories or Extensions every generated command `.use()`s, which types `ctx` in the callbacks after it. */
	use<const Us extends readonly [UseSource, ...Array<UseSource>]>(
		...sources: Us
	): Api<
		Operations,
		MergeContext<Deps, UsedContexts<Us>>,
		Added,
		ContextFactoriesOf<Us, AuthUse>,
		ClientUse
	>;
	/**
	 * Sends credentials with requests: `auth` runs at most once per invocation, on the first request
	 * that sends them, and reads the Contexts of the Context factories `.use()`d before it, which
	 * become the client's dependencies. Not those of an Extension, such as `confirm`: the client is a
	 * Context, and a Context's `.use()` takes only factories. Replaces the previous `auth`, with a new
	 * `client`; without `.auth()`, requests carry no credentials.
	 */
	auth(
		auth: ApiAuth<ClientDeps<AuthUse>>,
	): Api<
		Operations,
		Omit<Deps, "api"> & { api: ApiClient<Operations, ClientDeps<AuthUse>> },
		Added,
		AuthUse,
		AuthUse
	>;
	/**
	 * Asks to confirm an operation's `confirm` message before its request: resolving to nothing (or
	 * `true`) confirms it; resolving to `false`, or throwing, declines it, and nothing is sent.
	 */
	onConfirm(
		handler: (ctx: ContextBag<Deps>, message: string) => ConfirmResult | Promise<ConfirmResult>,
	): Api<Operations, Deps, Added, AuthUse, ClientUse>;
	/** The override for every operation, synchronous and pure; replaces the previous rule. */
	each(
		rule: (
			operation: Operation & { readonly id: OperationIdOf<Operations> },
		) => OperationOverride<Deps> | undefined,
	): Api<Operations, Deps, Added, AuthUse, ClientUse>;
	/** Overrides by operationId, whose fields replace the rule's; an entry for the same operationId replaces the previous one's fields. */
	override(entries: Overrides<Operations, Deps>): Api<Operations, Deps, Added, AuthUse, ClientUse>;
	/** Puts the app's own commands in a group path, such as `"dns records"` (`""` is the root), creating the group when no operation maps to it. */
	add<const Ds extends ReadonlyArray<ChildCommandDefinition>>(
		group: string,
		...definitions: Ds & { readonly [I in keyof Ds]: WholeDefinition<Ds[I]> }
	): Api<Operations, Deps, Added & AddedDeps<Ds>, AuthUse, ClientUse>;
}

/**
 * A handle as the chain builds it at run time, which tracks none of the types `Api` declares. The
 * callbacks are stored with an erased `ctx`: each generated command passes them its own, which has
 * every Context `Deps` lists, since it `.use()`s the client and the same sources.
 */
interface ApiHandle {
	readonly extension: Api["extension"];
	readonly client: ApiState["client"];
	readonly commands: ReadonlyArray<GeneratedDefinition>;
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
interface ApiBase {
	readonly id: string;
	/** Whether `spec` is a file: URL, whose document `crust build` copies into the build. */
	readonly isUrl: boolean;
	readonly baseUrl: string;
	readonly fetch?: DefineApiOptions["fetch"];
	readonly paginate?: DefineApiOptions["paginate"];
	readonly findOperation: (operationId: string) => Promise<Operation>;
	/** The spec, read once. */
	readonly document: () => SpecDocument;
	/**
	 * The generated top-level commands of each chain whose `commands` was read, and the plans they
	 * come from. Root commands from `.add("")` are left out: handles share them on purpose.
	 */
	readonly readCommands: Map<
		ApiState,
		{
			readonly generated: ReadonlyArray<GeneratedDefinition>;
			readonly built: () => Array<CommandPlan>;
		}
	>;
	/** Why a built CLI's `index.json` could not be read, once `commands` tried. */
	indexFailure?: Error;
}

/**
 * Sets up a CLI's HTTP API from its pinned OpenAPI document: an Extension that contributes the
 * `api` command, the `api` Context whose `call()` is typed by the registered spec in `Specs`
 * (by `id`, or the only one), else untyped, and a command per operation.
 */
export function defineApi<const Id extends string = never>(
	options: DefineApiOptions<Id>,
): Api<SpecOperationsOf<Specs, Id>>;
export function defineApi(options: DefineApiOptions): ApiHandle {
	const { spec, id = "openapi", paginate, baseUrl, fetch } = options;
	if (
		typeof __CRUST_BUILT__ === "undefined" &&
		!/^https?:$/.test(URL.parse(baseUrl)?.protocol ?? "")
	) {
		throw new CrustError(
			"DEFINITION",
			`defineApi: \`baseUrl\` must be an http: or https: URL, such as "https://api.example.com/v1"; got ${JSON.stringify(baseUrl)}`,
			{ subject: "extension", name: API, reason: "invalid-base-url" },
		);
	}
	const fromUrl = isUrl(spec);
	if (
		typeof __CRUST_BUILT__ === "undefined" &&
		(fromUrl ? spec.protocol !== "file:" : !isPlainObject(spec))
	) {
		throw new CrustError(
			"DEFINITION",
			"defineApi: `spec` must be a file: URL or the OpenAPI document as an object; specs are pinned, never fetched",
			{ subject: "extension", name: API, reason: "invalid-spec" },
		);
	}

	let loaded: SpecDocument | undefined;
	const document = (): SpecDocument => (loaded ??= fromUrl ? readSpec(spec, id) : givenJson(spec));
	let byId: Map<string, Array<Operation>> | undefined;
	const findOperation = async (operationId: string): Promise<Operation> => {
		byId ??= Map.groupBy(operations(document()).operations, (op) => op.id);
		const found = byId.get(operationId) ?? [];
		const [operation] = found;
		if (operation === undefined || found.length > 1) {
			throw new Error(
				operation === undefined
					? `api: no operation "${operationId}" in the OpenAPI document`
					: `api: the operationId "${operationId}" is ambiguous (${found.map((op) => operationLabel(op.method, op.path)).join(", ")})`,
			);
		}
		return operation;
	};

	return createApi(
		{
			id,
			isUrl: fromUrl,
			baseUrl,
			fetch,
			paginate,
			findOperation,
			document,
			readCommands: new Map(),
		},
		{
			client: apiClientContext({ baseUrl, fetch }, findOperation),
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
			extensionCommands: ["api"],
		}));
	// An operation with a problem is never built: the CLI works without it.
	const built = (): Array<CommandPlan> => {
		const { diagnostics, commands } = plan();
		const failed = new Set(diagnostics.map(({ operationId }) => operationId));
		return commands.filter(({ op }) => !failed.has(op.id));
	};
	// By `METHOD path`: an operation without an operationId is left out too. Only an app that read
	// `commands` has generated commands to leave one out of: `api` alone marks nothing.
	const unavailable = (): Map<string, string> => {
		const codes = new Map<string, string>();
		if (!base.readCommands.has(state)) {
			return codes;
		}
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
	// A built CLI's index names the top-level commands; without it there are none, and the
	// Extension reports why.
	let builtIndex: SpecIndex | undefined;
	const indexed = (): ReadonlyArray<GeneratedDefinition> => {
		try {
			const index = readBuiltFile(base.id, INDEX_FILE);
			if (!isSpecIndex(index)) {
				throw new Error(
					`api: the OpenAPI data "${builtFilePath(base.id, INDEX_FILE)}" is not an index this version of crustjs/openapi reads. Run \`crust build\`, and ship its "${base.id}" directory with the CLI.`,
				);
			}
			builtIndex = index;
			return indexedCommands(index, state.added, options, dataFile);
		} catch (error) {
			// A thrown non-Error becomes the cause of an Error with its text, which the Extension throws.
			base.indexFailure = Error.isError(error) ? error : new Error(String(error), { cause: error });
			return [];
		}
	};
	// The planned command at `words` below where `commands` are added, from the data its command
	// was built from: the index and the group's file in a built CLI.
	const planAt = (words: ReadonlyArray<string>): PlannedCommand | undefined => {
		const group = words.slice(0, -1).join(" ");
		const name = words.at(-1);
		const at = (each: CommandPlan) => each.group === group && each.name === name;
		if (builtIndex === undefined) {
			const found = built().find(at);
			return found && { plan: found, spec: base.document() };
		}
		const [top] = words;
		const root =
			words.length === 1 ? builtIndex.commands.find((each) => each.name === top) : undefined;
		if (root !== undefined) {
			const data = dataFile(root.file);
			return { plan: data.plan(root.operationId), spec: data.spec };
		}
		const grouped = builtIndex.groups.find((each) => each.name === top);
		if (grouped?.file === undefined) {
			return undefined;
		}
		const data = dataFile(grouped.file);
		const found = data.plans(grouped.operationIds).find(at);
		return found && { plan: found, spec: data.spec };
	};
	let extension: ApiHandle["extension"] | undefined;
	let commands: ReadonlyArray<GeneratedDefinition> | undefined;
	return Object.freeze({
		get extension() {
			return (extension ??= apiExtension(base, state, {
				unavailable,
				built,
				planAt,
				problems: () => buildProblems(plan().diagnostics),
			}));
		},
		client: state.client,
		get commands() {
			if (commands === undefined) {
				commands =
					base.isUrl && !isSourceRun()
						? indexed()
						: generateCommands(built(), state.added, { ...options, spec: base.document() });
				const shared = new Set(
					state.added.flatMap(({ group, definitions }) => (group === "" ? definitions : [])),
				);
				base.readCommands.set(state, {
					generated: commands.filter((definition) => !shared.has(definition)),
					built,
				});
			}
			return commands;
		},
		use: (...sources: ReadonlyArray<UseSource>) =>
			createApi(base, { ...state, sources: [...state.sources, ...sources] }),
		auth: (auth: ApiAuth) =>
			createApi(base, {
				...state,
				client: apiClientContext(
					{ baseUrl: base.baseUrl, fetch: base.fetch, auth },
					base.findOperation,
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

/**
 * The `api` Extension of a handle with the chain `state`: `api --list` marks the operations it
 * leaves out, and `crust build` fails with the handle's `problems` that need a decision, then
 * writes the data files of its `built` commands.
 */
function apiExtension(
	base: ApiBase,
	state: ApiState,
	{
		unavailable,
		built,
		planAt,
		problems,
	}: {
		readonly unavailable: () => ReadonlyMap<string, string>;
		readonly built: () => ReadonlyArray<CommandPlan>;
		readonly planAt: (words: ReadonlyArray<string>) => PlannedCommand | undefined;
		readonly problems: () => string | undefined;
	},
): ApiHandle["extension"] {
	const { id } = base;
	// Each `api preview` invocation's generated request, by its parsed `target` array, which core
	// creates per invocation (a caller's signal is not): the hooks do not `.use()` the client, whose
	// dependencies' flags would otherwise go on every command of the app.
	const previews = new WeakMap<ReadonlyArray<string>, GeneratedPreview>();
	/**
	 * The generated commands of this handle that the command at a canonical `path`, whose snapshot
	 * is `command`, can be. Where the app's tree places a top-level generated command on the path
	 * (its first mount, `commandPathOf`), that decides: one, or none for a command `.add()`ed there.
	 * Below a further mount, which the tree does not tell, it is every planned command a tail of the
	 * path names and `command` has the shape of. Reads no group file a path does not route through.
	 */
	const generatedAt = (
		scopeDepth: number,
		path: ReadonlyArray<string>,
		command: () => CommandSnapshot,
		commandPathOf: ExtensionContext["commandPathOf"],
	): ReadonlyArray<MountedCommand> => {
		const generated = base.readCommands.get(state)?.generated ?? [];
		const tails: Array<{
			readonly words: ReadonlyArray<string>;
			readonly mount: ReadonlyArray<string>;
		}> = [];
		for (let depth = scopeDepth; depth < path.length; depth++) {
			for (const definition of generated) {
				if (definition.name !== path[depth]) {
					continue;
				}
				const mount = commandPathOf(definition);
				if (mount === undefined) {
					continue;
				}
				const words = path.slice(depth);
				if (mount.length === depth + 1 && mount.every((word, at) => word === path[at])) {
					const found = planAt(words);
					return found === undefined ? [] : [{ ...found, path: path.slice(scopeDepth) }];
				}
				tails.push({ words, mount });
			}
		}
		return tails.flatMap(({ words, mount }) => {
			const found = planAt(words);
			return found !== undefined && isPlannedCommand(command(), found.plan)
				? [{ ...found, path: [...mount.slice(scopeDepth, -1), ...words] }]
				: [];
		});
	};
	const loadSpec = async () => base.document();
	const mismatch = (detail: string) =>
		new CrustError(
			"DEFINITION",
			`defineApi: ${detail}; take \`extension\` and \`commands\` from the same handle, and add \`commands\` whole (\`exclude\` an operation to leave it out)`,
			{ subject: "extension", name: API, reason: "commands-mismatch" },
		);
	const extension = defineExtension(API)
		.provide(state.client())
		.add(
			createApiCommand(state.client, loadSpec, {
				baseUrl: base.baseUrl,
				paginate: base.paginate,
				unavailable,
				preview: createPreviewCommand({
					baseUrl: base.baseUrl,
					paginates: base.paginate !== undefined,
					generated: previews,
				}),
			}),
		)
		.setup((ctx) => {
			if (base.indexFailure !== undefined) {
				throw base.indexFailure;
			}
			// A built CLI's commands were checked when it was built.
			if (typeof __CRUST_BUILT__ === "undefined" && isSourceRun()) {
				for (const [chain, { generated }] of base.readCommands) {
					if (chain === state) {
						continue;
					}
					if (generated.some((definition) => ctx.commandPathOf(definition) !== undefined)) {
						throw mismatch("the app holds generated commands of another chain of this API");
					}
				}
			}
		})
		.preRun(async (ctx) => {
			const { path } = ctx.scope;
			if (
				ctx.commandPath.length === path.length + 2 &&
				ctx.commandPath[path.length] === "api" &&
				ctx.commandPath[path.length + 1] === "preview"
			) {
				const { target, argv } = ctx.input.args;
				// A request path is previewed by the command itself; its values are not checked yet.
				if (!isStringArray(target)) {
					return;
				}
				const [first] = target;
				if (first === undefined || first.startsWith("/")) {
					return;
				}
				const parsed = await ctx.parseCommandArgv(
					[...path, ...target],
					isStringArray(argv) ? argv : [],
				);
				// Read only when the commands are looked up by snapshot, so nothing is projected before then.
				const candidates = generatedAt(
					path.length,
					parsed.path,
					() => parsed.command,
					ctx.commandPathOf,
				);
				const [found] = candidates;
				if (found === undefined) {
					throw new CrustError(
						"PARSE",
						`api preview: "${target.join(" ")}" is not a command generated from the OpenAPI spec`,
						{ argument: "target" },
					);
				}
				if (candidates.length > 1) {
					const where = candidates
						.map(({ path: candidate, plan }) => `"${candidate.join(" ")}" (${plan.op.id})`)
						.join(" or ");
					throw new CrustError(
						"PARSE",
						`api preview: "${target.join(" ")}" fits several generated commands, as the app adds them more than once: preview ${where} instead`,
						{ argument: "target" },
					);
				}
				// A binding is never called: its value is the placeholder `{name}`. The builder asks only
				// for those the operation has an input of, as the command does.
				const bound: Array<string> = [];
				const request = await operationRequest(
					found.spec,
					found.plan,
					{ arg: parsed.args, flag: parsed.flags },
					(name) => {
						bound.push(name);
						return `{${name}}`;
					},
				);
				previews.set(target, { request, bound });
			}
		})
		// A broken build fails every invocation with why, also one a missing command fails first. The
		// error carries it for a selected Renderer; the printer shows it otherwise, also for a thrown
		// value that is not an Error.
		.onError((error, ctx) => {
			const failure = base.indexFailure;
			if (failure === undefined || error === failure) {
				return undefined;
			}
			if (Error.isError(error)) {
				// Defined, not assigned: a DOMException's `message` is a getter on its prototype, which an
				// own property shadows.
				try {
					Object.defineProperty(error, "message", {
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
	// `crust build` runs build hooks from source; the `typeof` test lets a Crust-built bundle
	// fold this and drop the spec slicing.
	if (typeof __CRUST_BUILT__ === "undefined") {
		return extension.build(async ({ snapshot }) => {
			// The app has this handle's generated commands only if it read its `commands`, the one way to
			// get them; one that never did uses `api` alone, whatever commands of its own it has.
			const holds = base.readCommands.has(state);
			// Before any file: for an app that holds the commands, one that needs a decision fails the build.
			const problem = holds ? problems() : undefined;
			if (problem !== undefined) {
				throw new Error(problem);
			}
			if (!base.isUrl) {
				return [];
			}
			// `id` names one directory; `artifactPath` alone would accept `a/b`.
			if (/[\\/]/.test(id)) {
				throw new Error(`\`id\` must be a single directory name, got ${JSON.stringify(id)}.`);
			}
			// Fails for an `id` the built CLI could not look up, by the lookup's own rule.
			artifactPath(id);
			const document = base.document();
			const text = JSON.stringify(document);
			const files = new Map([[BUILT_SPEC_FILE, text]]);
			const plans = holds ? built() : [];
			// Where the app mounts this handle's commands, or `undefined` when it does not.
			const missing = holds ? missingCommands(snapshot, plans) : undefined;
			// The index claims the app's commands: those of this handle's plan, or none of any.
			if (missing !== undefined && missing.length > 0) {
				throw mismatch(
					`the app's generated commands are not this handle's: missing or different ${missing.map((path) => `"${path}"`).join(", ")}`,
				);
			}
			// This handle's commands are not in the app, or it generates none: another handle's may be.
			if (missing === undefined || plans.length === 0) {
				for (const [chain, other] of base.readCommands) {
					if (chain === state) {
						continue;
					}
					const otherPlans = other.built();
					if (otherPlans.length > 0 && missingCommands(snapshot, otherPlans) !== undefined) {
						throw mismatch("the app's generated commands are those of another handle of this API");
					}
				}
			}
			if (missing !== undefined) {
				for (const [path, content] of specDataFiles(document, text, plans, state.added)) {
					files.set(path, content);
				}
			}
			return [...files].map(([path, content]) => ({ path: `${id}/${path}`, content }));
		});
	}
	return extension;
}

/** A planned command and the spec its schemas resolve in. */
interface PlannedCommand {
	readonly plan: CommandPlan;
	readonly spec: SpecDocument;
}

/** A planned command, and its path below the root where the app first adds it. */
interface MountedCommand extends PlannedCommand {
	readonly path: ReadonlyArray<string>;
}
