import { confirmation, help } from "../../src/extensions/index.ts";
import { defineCommand, defineContext, defineExtension, execute, run } from "../../src/index.ts";
import type { AnyCommandDefinition, ContextMap } from "../../src/index.ts";
import { apiClient, apiCommand, bearerAuth, defineApi } from "../../src/openapi/index.ts";
import type { ApiClient, OpenApiSpec } from "../../src/openapi/index.ts";
import type { SpecOperationsOf } from "../../src/openapi/typed-client.ts";
import type { Equal, Expect } from "../support/helpers.ts";

interface User {
	id: string;
	name: string;
	email?: string | null;
}
type NoParameters = { query?: never; header?: never; path?: never; cookie?: never };

// The shapes inspex registers: openapi-typescript's `operations`, keyed by operationId.
interface AcmeOperations {
	getUser: {
		parameters: {
			query?: { expand?: boolean };
			header?: { "X-Request-Id"?: string };
			path: { id: string };
			cookie?: never;
		};
		requestBody?: never;
		responses: {
			200: { headers: { [name: string]: unknown }; content: { "application/json": User } };
			404: {
				headers: { [name: string]: unknown };
				content: { "application/json": { message: string } };
			};
		};
	};
	listUsers: {
		parameters: {
			query?: { role?: "admin" | "member" };
			header?: never;
			path?: never;
			cookie?: never;
		};
		requestBody?: never;
		responses: {
			200: { headers: { [name: string]: unknown }; content: { "application/json": Array<User> } };
		};
	};
	createUser: {
		parameters: NoParameters;
		requestBody: { content: { "application/json": { name: string; email?: string } } };
		responses: {
			201: { headers: { [name: string]: unknown }; content: { "application/json": User } };
		};
	};
	updateUser: {
		parameters: { query?: never; header?: never; path: { id: string }; cookie?: never };
		requestBody?: { content: { "application/merge-patch+json": { name?: string } } };
		responses: {
			200: { headers: { [name: string]: unknown }; content: { "application/json": User } };
			"2XX": {
				headers: { [name: string]: unknown };
				content: { "application/json": { queued: true } };
			};
		};
	};
	deleteUser: {
		parameters: { query?: never; header?: never; path: { id: string }; cookie?: never };
		requestBody?: never;
		responses: { 204: { headers: { [name: string]: unknown }; content?: never } };
	};
	getAvatar: {
		parameters: { query?: never; header?: never; path: { id: string }; cookie?: never };
		requestBody?: never;
		responses: { 200: { headers: { [name: string]: unknown }; content: { "image/png": string } } };
	};
	getReport: {
		parameters: NoParameters;
		requestBody?: never;
		responses: {
			200: {
				headers: { [name: string]: unknown };
				content: { "application/json": { title: string }; "application/xml": string };
			};
		};
	};
	signUser: {
		parameters: {
			query?: never;
			header: { "X-Signature": string };
			path: { id: string };
			cookie?: never;
		};
		requestBody?: never;
		responses: { 204: { headers: { [name: string]: unknown }; content?: never } };
	};
	ping: {
		parameters: NoParameters;
		requestBody?: never;
		responses: {
			default: { headers: { [name: string]: unknown }; content: { "application/json": string } };
		};
	};
}

interface BillingOperations {
	getInvoice: {
		parameters: { query?: never; header?: never; path: { invoice: string }; cookie?: never };
		requestBody?: never;
		responses: {
			200: {
				headers: { [name: string]: unknown };
				content: { "application/json": { total: number } };
			};
		};
	};
}

// Two registered specs, as inspex adds them for acme.openapi.jsonc and billing.openapi.jsonc.
declare module "../../src/openapi/typed-client.ts" {
	interface Specs {
		acme: { paths: {}; components: {}; operations: AcmeOperations };
		billing: { paths: {}; components: {}; operations: BillingOperations };
	}
}

const spec = new URL("./acme.openapi.jsonc", import.meta.url);
declare const maybeQuery: { role: "admin" } | undefined;
const baseUrl = "https://api.acme.test";

function _typecheckRegisteredSpecById() {
	const acme = defineApi({ id: "acme", spec, baseUrl });
	// A spread does not prove that the service client is already provided.
	acme.command(defineCommand("gh").provide(...(maybeQuery ? [region()] : [])));
	// @ts-expect-error -- a service supplies its own client
	acme.command(defineCommand("tool").provide(acme.client()));
	// @ts-expect-error -- the standalone contribution is not part of service assembly
	acme.command(defineCommand("tool").extend(acme.extension));
	// @ts-expect-error -- the client-only Extension would duplicate the service client too
	acme.command(defineCommand("tool").extend(apiClient({ id: "acme", spec, baseUrl })));
	defineCommand("acme")
		.extend(acme.extension)
		.add(
			defineCommand("whoami", {})
				.use(acme.client)
				.action(async ({ ctx }) => {
					const api = await ctx.api;
					const user = await api.call("getUser", { path: { id: "42" }, query: { expand: true } });
					type _User = Expect<Equal<typeof user, User>>;
					// Nothing required: the argument is optional.
					const users = await api.call("listUsers");
					type _Users = Expect<Equal<typeof users, Array<User>>>;
					await api.call("listUsers", { query: { role: "admin" } });
					// An optional part may hold `undefined`, as when it is passed on from a value that may be unset.
					await api.call("listUsers", { query: maybeQuery });
					const created = await api.call("createUser", { body: { name: "Ada" } });
					type _Created = Expect<Equal<typeof created, User>>;
					// An optional body; several 2xx responses give a union.
					const updated = await api.call("updateUser", { path: { id: "1" } });
					type _Updated = Expect<Equal<typeof updated, User | { queued: true }>>;
					const gone = await api.call("deleteUser", { path: { id: "1" } });
					type _Gone = Expect<Equal<typeof gone, undefined>>;
					// Not JSON: the Response, typed unknown.
					const avatar = await api.call("getAvatar", { path: { id: "1" } });
					type _Avatar = Expect<Equal<typeof avatar, unknown>>;
					// JSON and another media type for one status: the JSON body, which call() asks for.
					const report = await api.call("getReport");
					type _Report = Expect<Equal<typeof report, { title: string }>>;
					// Every operation takes an Accept override, as `Accept` or `accept`, next to its own headers.
					await api.call("getReport", { header: { Accept: "application/xml" } });
					await api.call("getReport", { header: { accept: "application/xml" } });
					await api.call("getUser", {
						path: { id: "1" },
						header: { Accept: "a", "X-Request-Id": "r" },
					});
					await api.call("signUser", {
						path: { id: "1" },
						header: { "X-Signature": "s", Accept: "a" },
					});
					// @ts-expect-error -- a header the operation does not declare
					await api.call("getReport", { header: { "X-Other": "1" } });
					// @ts-expect-error -- a header the operation does not declare, next to its own
					await api.call("getUser", { path: { id: "1" }, header: { "X-Other": "1" } });
					// @ts-expect-error -- Accept does not stand in for a required header
					await api.call("signUser", { path: { id: "1" }, header: { Accept: "a" } });
					// @ts-expect-error -- the override is text
					await api.call("getReport", { header: { Accept: 1 } });
					// No 2xx response: unknown.
					const pong = await api.call("ping");
					type _Pong = Expect<Equal<typeof pong, unknown>>;
					await api.call("ping", {});
					// @ts-expect-error -- ping declares no request body
					await api.call("ping", { body: { unexpected: true } });
					// @ts-expect-error -- not an input object
					await api.call("ping", 1);

					// @ts-expect-error -- not an operationId of acme
					await api.call("getUsr", { path: { id: "42" } });
					// @ts-expect-error -- the path parameter is required
					await api.call("getUser", { query: { expand: true } });
					// @ts-expect-error -- the input is required
					await api.call("getUser");
					// @ts-expect-error -- a parameter the operation does not have
					await api.call("getUser", { path: { id: "42", other: "x" } });
					// @ts-expect-error -- a body field the schema does not have
					await api.call("createUser", { body: { nmae: "Ada" } });
					// @ts-expect-error -- the body is required
					await api.call("createUser");
					// @ts-expect-error -- a query value of the wrong type
					await api.call("listUsers", { query: { role: "owner" } });
					// @ts-expect-error -- not a field of the result
					const _nickname = user.nickname;
					// The untyped escape hatch stays.
					await api.fetch("/users");
				}),
		);
}

function _typecheckSecondRegisteredSpecById() {
	const billing = defineApi({ id: "billing", spec, baseUrl });
	defineCommand("invoice", {})
		.use(billing.client)
		.action(async ({ ctx }) => {
			const api = await ctx.api;
			const invoice = await api.call("getInvoice", { path: { invoice: "in_1" } });
			type _Invoice = Expect<Equal<typeof invoice, { total: number }>>;
			// @ts-expect-error -- an operationId of the other spec
			await api.call("getUser", { path: { id: "42" } });
			// A spec with one operation checks its input too.
			// @ts-expect-error -- the input is required
			await api.call("getInvoice");
			// @ts-expect-error -- a parameter the operation does not have
			await api.call("getInvoice", { path: { invoce: "in_1" } });
			// @ts-expect-error -- a parameter value of the wrong type
			await api.call("getInvoice", { path: { invoice: 1 } });
			// @ts-expect-error -- a body the operation does not take
			await api.call("getInvoice", { path: { invoice: "in_1" }, body: { wrong: true } });
		});
}

function _typecheckUntyped() {
	// Two registered specs and no `id`, or an `id` nobody registered: untyped.
	for (const handle of [
		defineApi({ spec, baseUrl }),
		defineApi({ id: "unregistered", spec: { openapi: "3.1.0", paths: {} }, baseUrl }),
	]) {
		defineCommand("any", {})
			.use(handle.client)
			.action(async ({ ctx }) => {
				const api = await ctx.api;
				const data = await api.call("anything", { path: { id: 1 }, query: { tags: ["a", "b"] } });
				type _Data = Expect<Equal<typeof data, unknown>>;
				await api.call("anything");
				type _Client = Expect<Equal<typeof api, ApiClient>>;
				// @ts-expect-error -- the input's locations are still checked
				await api.call("anything", { cookie: {} });
			});
	}
}

function _typecheckRegistrySelection() {
	type One = { acme: { paths: {}; components: {}; operations: AcmeOperations } };
	// The only registered spec types a handle without an `id`; `Specs[never]` is not `never`.
	type _Sole = Expect<Equal<SpecOperationsOf<One, never>, AcmeOperations>>;
	type _Empty = Expect<Equal<SpecOperationsOf<{}, never>, unknown>>;
}

function _typecheckSpecIsAUrlOrAnObject() {
	// @ts-expect-error -- a path, not a URL
	defineApi({ spec: "./acme.openapi.jsonc", baseUrl });
}

function _typecheckAddTakesWholeDefinitions() {
	// @ts-expect-error -- commands contributed to a service are children too
	defineApi({ spec, baseUrl }).add("tools", defineCommand("docs").extend(help()));
	const erased: AnyCommandDefinition = purge;
	// @ts-expect-error -- an erased definition hides the Contexts it uses (`region`)
	defineApi({ spec, baseUrl }).add("", erased);
	const partial: Omit<typeof purge, "as"> = purge;
	// @ts-expect-error -- a definition without `.as()` is incomplete
	defineApi({ spec: { openapi: "3.1.0", paths: {} }, baseUrl }).add("", partial);
	// Definitions of different shapes and Contexts, listed or spread from an array.
	const ping = defineCommand("ping").action(() => {});
	defineApi({ spec, baseUrl }).add("", purge, ping);
	const mixed = [purge, ping];
	defineApi({ spec, baseUrl }).add("tools", ...mixed);
}

function _typecheckSpecShapes() {
	defineApi({
		spec: { openapi: "3.1.0", paths: { "/users": { get: { operationId: "listUsers" } } } },
		baseUrl,
	});
	// What TypeScript infers for `import spec from "./acme.openapi.json"`: literal properties, no index signature.
	const imported = {
		openapi: "3.1.0",
		info: { title: "Acme", version: "1" },
		paths: {
			"/users/{id}": {
				get: {
					operationId: "getUser",
					parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
					responses: { "200": { description: "OK" } },
				},
			},
		},
		tags: [{ name: "users", description: "Users" }],
		"x-count": 1,
		"x-none": null,
	};
	defineApi({ spec: imported, baseUrl });
	const readonlySpec = {
		openapi: "3.1.0",
		paths: { "/users": { get: { operationId: "listUsers", tags: ["users"] } } },
	} as const;
	defineApi({ spec: readonlySpec, baseUrl });
	// Without `exactOptionalPropertyTypes`, an imported `.json` file types a key that some items of
	// an array omit, such as a parameter's `required`, as `undefined` on the others.
	const optional: {
		openapi: string;
		paths: {};
		parameters: Array<{ name: string; required: boolean } | { name: string; required?: undefined }>;
		summary?: string | undefined;
	} = { openapi: "3.1.0", paths: {}, parameters: [{ name: "id", required: true }, { name: "q" }] };
	const api = defineApi({ spec: optional, baseUrl });
	// An override's `outputSchema` held in a variable is typed the same way.
	const result: { type: string; description?: string | undefined } = { type: "string" };
	api.each(() => ({ unwrap: (body) => body, outputSchema: result }));
}

function _typecheckSpecType(document: OpenApiSpec) {
	const _users = document.paths?.["/users"];
	// @ts-expect-error -- `paths` is an object
	const _typo: OpenApiSpec = { paths: "users" };
}

const account = defineContext("account").setup(() => ({ id: "acc_1" }));
const region = defineContext("region").setup(() => "eu");
const purge = defineCommand("purge")
	.use(region)
	.action(async ({ ctx }) => {
		await ctx.region;
	});

function _typecheckServiceExtensions() {
	const confirm = defineContext("confirm").setup(() => async (_message: string) => {});
	const builder = defineCommand("svc").provide(confirm());
	const service = defineApi({ spec, baseUrl });
	const remove = defineCommand("remove").use(confirmation);
	const grouped = service.add("tools", remove).command(builder);
	const generated = service.use(confirmation).command(builder);
	// @ts-expect-error -- a matching Context does not install the Extension used by remove
	void run(grouped, ["tools", "remove"]);
	// @ts-expect-error -- generated operations also require the Extension itself
	void run(generated, ["users", "list"]);
	// @ts-expect-error -- renaming a service does not drop its requirements
	void run(defineCommand("host").add(grouped.as("other")), []);
	void run(defineCommand("host").extend(confirmation()).add(grouped), []);
	void run(service.use(confirmation).command(builder.extend(confirmation())), []);
	void run(service.add("tools", remove.extend(confirmation())).command("svc"), []);
	// A flagless grouped command cannot close the input of an unrelated dynamic operation.
	const plain = service.add("tools", defineCommand("other")).command("svc");
	void run(plain, ["list"], { flags: { limit: 3 } });
}

function _typecheckServiceDefaults() {
	const service = defineApi({ spec, baseUrl });
	const builder = defineCommand("svc").extend(defineExtension("defaults").provide(region()));
	const generated = service
		.use(region)
		.onConfirm(async (ctx) => (await ctx.region).trim() !== "")
		.command(builder);
	const grouped = service.add("tools", purge).command(builder);
	void run(generated, []);
	void run(grouped, []);
	const numeric = defineContext("region").setup(() => 1);
	const host = defineCommand("host").provide(numeric());
	// @ts-expect-error -- the ancestor overrides the generated callback's string default
	host.add(generated);
	// @ts-expect-error -- a later override also reaches the grouped action
	defineCommand("host").add(grouped).provide(numeric());
	const local = purge.extend(defineExtension("local").provide(region()));
	const tools = service.add("tools", local).command("svc");
	void run(tools, ["tools", "purge"]);
	// @ts-expect-error -- the ancestor also overrides a default installed on the grouped child
	host.add(tools);
	void run(host.add(service.use(region).command(builder.provide(region()))), []);
}

function _typecheckReplaceableServiceDefault() {
	const service = defineApi({ spec, baseUrl });
	const optional = defineContext("region").setup((): string | undefined => undefined);
	const builder = defineCommand("svc").extend(defineExtension("defaults").provide(optional()));
	const grouped = service.add("tools", purge).command(builder);
	const generated = service.use(region).command(builder);
	const host = defineCommand("host").provide(region());
	void run(host.add(grouped), ["svc", "tools", "purge"]);
	void run(defineCommand("host").add(generated).provide(region()), []);
	// @ts-expect-error -- without a replacement, the default could be undefined
	void run(grouped, []);
	// @ts-expect-error -- an unrelated host does not replace the default
	void run(defineCommand("host").add(generated), []);
	// @ts-expect-error -- entry-only services cannot rely on an ancestor
	service.use(region).command(builder.extend(help()));
	// @ts-expect-error -- a local explicit provider cannot be replaced by an ancestor
	service.use(region).command(builder.provide(optional()));
}

function _typecheckDynamicProviders(enabled: boolean) {
	const service = defineApi({ spec, baseUrl });
	const builder = defineCommand("svc").provide(...(enabled ? [account()] : []));
	const child = service.use(region).command(builder);
	void run(defineCommand("host").provide(region()).add(child), []);
	// @ts-expect-error -- a conditional spread cannot satisfy the service's region requirement
	void run(defineCommand("host").add(child), []);
	void run(service.use(region).command(builder.provide(region())), []);
	const numeric = defineContext("region").setup(() => 1);
	// @ts-expect-error -- the forwarded requirement still checks the ancestor's value type
	defineCommand("host").provide(numeric()).add(child);
	// @ts-expect-error -- region is known even beside a string index
	service.use(region).command(builder.provide(numeric()));
	// @ts-expect-error -- the explicit client still duplicates the service's own provider
	service.command(builder.provide(service.client()));
}

function _typecheckChainContexts() {
	const acme = defineApi({ spec, baseUrl })
		.use(confirmation, account)
		.onConfirm(async (ctx, message) => (await ctx.confirm)(message))
		.each((op) => ({
			bind: { id: async (ctx) => (await ctx.account).id },
			confirm: op.method === "delete" ? `Delete ${op.path}?` : undefined,
		}))
		.add("users", purge);
	// @ts-expect-error -- `.add()` takes command definitions, not objects that look like one
	defineApi({ spec, baseUrl }).add("users", { name: "purge" });
	// Every Context the generated and the added commands use is provided.
	const root = defineCommand("acme").extend(confirmation());
	// @ts-expect-error -- a deferred command retains builder state but cannot be extended
	acme.command(root.defer((command) => command));
	const entry = root.extend(help());
	const standalone = acme.command(entry.provide(account(), region()));
	void run(standalone, []);
	// @ts-expect-error -- the service retains the entry builder's root-only Extension
	defineCommand("suite").add(standalone.as("east"));
	// @ts-expect-error -- an entry-only service cannot get region from an ancestor
	acme.command(entry.provide(account()));
	const missingRegion = acme.command(root.provide(account()));
	// @ts-expect-error -- FIX_MISSING_DEPENDENCY: `region`, which the added `purge` uses
	void run(defineCommand("suite").add(missingRegion), []);
	const missingAccount = acme.command(root.provide(region()));
	// @ts-expect-error -- FIX_MISSING_DEPENDENCY: `account`, which `.use()` declared
	void run(defineCommand("suite").add(missingAccount), []);

	// A parent can satisfy the service's requirements, including after renaming it.
	const child = acme.command("east", { aliases: ["e"] });
	const suite = defineCommand("suite").extend(confirmation()).add(child, child.as("mirror"));
	void run(suite.provide(account(), region()), []);
	// @ts-expect-error -- the parent still needs to supply the added command's `region`
	void run(suite.provide(account()), []);
	// @ts-expect-error -- the service supplies its own client, not a separate command array
	const _commands = acme.commands;
	// @ts-expect-error -- configure the builder before passing it to `.command()`
	child.add(purge);

	defineApi({ spec, baseUrl })
		.use(account)
		// @ts-expect-error -- `confirm` was not `.use()`d before
		.onConfirm(async (ctx, message) => (await ctx.confirm)(message));
	defineApi({ spec, baseUrl })
		.use(confirmation)
		// @ts-expect-error -- a binding resolves to a string
		.each(() => ({ bind: { id: async (ctx) => (await ctx.confirm)("x") } }));
	// An added command's Contexts are not the generated commands': `.use()` them for a callback.
	defineApi({ spec, baseUrl })
		.add("users", purge)
		.onConfirm(async (ctx) => {
			// @ts-expect-error -- `region` is only used by the added `purge`
			await ctx.region;
		});
	defineApi({ spec, baseUrl })
		.add("users", purge)
		// @ts-expect-error -- `region` is only used by the added `purge`
		.each(() => ({ bind: { id: async (ctx) => await ctx.region } }));
	// A handler may also resolve to a boolean, as a prompt does: `false` declines.
	defineApi({ spec, baseUrl }).onConfirm(async () => false);
	defineApi({ spec, baseUrl })
		// @ts-expect-error -- a confirmation is nothing, a boolean, or a throw
		.onConfirm(async () => "yes");
	// The client is in `ctx` from the start.
	defineApi({ spec, baseUrl }).each(() => ({
		bind: { id: async (ctx) => (await ctx.api).baseUrl },
	}));
}

const profile = defineContext("profile")
	.flags({ profile: { type: "string", description: "Account to use" } })
	.setup(({ flags }) => flags.profile);
declare const login: {
	profile(name: string | undefined): {
		token(options: { signal: AbortSignal; baseUrl: string }): Promise<{ value: string }>;
	};
	token: (options: { signal: AbortSignal; baseUrl: string }) => Promise<{ value: string }>;
};

function _typecheckAuthSpreads(enabled: boolean) {
	const head = defineContext("head").setup(() => 1);
	const requiredRegion = defineContext("region")
		.flags({ region: { type: "string", required: true, description: "Region" } })
		.setup(({ flags }) => flags.region);
	const profiles = enabled ? [profile] : [];
	const accounts = enabled ? [account] : [];
	const service = defineApi({ spec, baseUrl, command: apiCommand })
		.use(head, ...profiles)
		.use(requiredRegion, ...accounts)
		.auth(async ({ ctx }) => {
			type _Head = Expect<Equal<Awaited<typeof ctx.head>, number>>;
			type _Region = Expect<Equal<Awaited<typeof ctx.region>, string>>;
			// @ts-expect-error -- the account spread may be empty
			const _id = (await ctx.account).id;
			return { authorization: (await ctx.account)?.id ?? (await ctx.region) };
		});
	const read = defineCommand("read")
		.use(service.client)
		.action(({ flags }) => flags.region.toUpperCase());
	const root = defineCommand("acme").provide(head(), profile(), requiredRegion());
	// @ts-expect-error -- the host must still provide a possible account
	void run(root.extend(service.extension), []);
	const mounted = service.command(root.provide(account()).add(read));
	void run(mounted, ["read"], { flags: { region: "eu" } });
	// @ts-expect-error -- region is fixed between the two spreads
	void run(mounted, ["read"]);
	void run(mounted, ["api"], { args: { path: "/x" }, flags: { region: "eu" } });
	// @ts-expect-error -- the raw command also requires region
	void run(mounted, ["api"], { args: { path: "/x" } });
}

function _typecheckAuthChain() {
	// `auth` reads exactly the Contexts of the factories `.use()`d before it.
	const api = defineApi({ spec, baseUrl, command: apiCommand })
		.use(profile, account)
		.auth(async ({ ctx }) => {
			type _Profile = Expect<Equal<Awaited<typeof ctx.profile>, string | undefined>>;
			type _Account = Expect<Equal<Awaited<typeof ctx.account>, { id: string }>>;
			// @ts-expect-error -- nor the client itself
			const _api = ctx.api;
			return { authorization: `Bearer ${await ctx.profile}` };
		});
	const session = defineContext("session")
		.use(account)
		.setup(async ({ ctx }) => (await ctx.account).id);
	defineApi({ spec, baseUrl })
		.use(session)
		.auth(async ({ ctx }) => {
			// @ts-expect-error -- not the Contexts their setups use
			const _account = ctx.account;
			return { authorization: `Bearer ${await ctx.session}` };
		});
	const whoami = defineCommand("whoami")
		.use(api.client, profile)
		.action(async ({ ctx }) => {
			// A command reads the Contexts its `auth` reads only by naming them beside the client.
			type _Profile = Expect<Equal<Awaited<typeof ctx.profile>, string | undefined>>;
			// A helper generic in the Contexts `auth` reads takes it; one typed with the plain client does not.
			const helper = <AuthDeps extends ContextMap>(client: ApiClient<unknown, AuthDeps>) =>
				client.baseUrl;
			helper(await ctx.api);
			// @ts-expect-error -- the plain client's `auth` reads no Contexts
			const _plain: ApiClient = await ctx.api;
		});
	// Contexts `.use()`d after `.auth()` are the callbacks', not the client's.
	const acme = api
		.use(confirmation, region)
		.onConfirm(async (ctx, message) => (await ctx.confirm)(message))
		.each(() => ({ bind: { id: async (ctx) => `${await ctx.profile}-${await ctx.region}` } }))
		.add("users", whoami);
	const root = defineCommand("acme").provide(account(), region()).extend(confirmation());
	void run(acme.command(root.provide(profile())), []);
	const missingProfile = acme.command(root);
	// @ts-expect-error -- FIX_MISSING_DEPENDENCY: `profile`, which `auth` reads
	void run(defineCommand("suite").add(missingProfile), []);
	const standalone = root.extend(acme.extension);
	// @ts-expect-error -- the standalone raw command needs `profile` too
	void run(standalone, []);
	// An app command uses the client of the handle the app extends, or of one before it after the same `.auth()`.
	defineCommand("acme")
		.provide(profile(), account())
		.extend(acme.extension)
		.add(whoami)
		.add(
			defineCommand("me")
				.use(acme.client, profile)
				.action(async ({ ctx }) => {
					await ctx.profile;
				}),
		);

	// The client of another `.auth()`, whose `auth` reads Contexts the app's client does not.
	const plain = defineApi({ spec, baseUrl });
	const wrongAuth = defineCommand("acme")
		.provide(profile(), account())
		.extend(plain.extension)
		.add(whoami);
	// @ts-expect-error -- `api`, a client whose `auth` reads `profile` and `account`
	void run(wrongAuth, []);
	const partialAuth = defineCommand("acme")
		.provide(profile(), account())
		.extend(plain.use(profile).auth(async () => undefined).extension)
		.add(whoami);
	// @ts-expect-error -- the same, also when the extended `auth` reads some of them
	void run(partialAuth, []);
	// A nested service supplies its own client even with a different client on its parent.
	const suite = defineCommand("suite")
		.provide(profile(), account(), region(), plain.client())
		.extend(confirmation())
		.add(acme.command("authed"));
	void run(suite, []);
	// An app command added to the group of a handle after another `.auth()`.
	const supplied = defineCommand("acme").provide(profile(), account());
	// @ts-expect-error -- a command on the builder needs the same client as a grouped command
	plain.command(supplied.add(whoami));
	// @ts-expect-error -- the grouped command expects the client whose auth reads profile and account
	plain.add("users", whoami).command(supplied);
	// The reverse: the client of a handle before `.auth()`, in an app that extends one after it.
	const before = defineCommand("before")
		.use(plain.client)
		.action(async ({ ctx }) => {
			await ctx.api;
		});
	const beforeAuth = defineCommand("acme")
		.provide(profile(), account(), region())
		.extend(confirmation(), acme.extension)
		.add(before);
	// @ts-expect-error -- `api`, a client whose `auth` reads no Contexts
	void run(beforeAuth, []);
	// The same command `.add()`ed to the handle before its `.auth()`.
	const late = plain
		.add("users", before)
		.use(profile)
		.auth(async () => undefined);
	// @ts-expect-error -- the grouped command expects the client from before `.auth()`
	late.command("acme");
	// Commands `.add()`ed from a named array count as its element type, in both directions.
	const befores = [before];
	const authedWithBefores = api.add("users", ...befores);
	// @ts-expect-error -- the grouped command expects a client whose auth reads no Contexts
	authedWithBefores.command(supplied);
	const whoamis = [whoami];
	const plainWithWhoamis = plain.add("users", ...whoamis);
	// @ts-expect-error -- the grouped command expects a client whose auth reads profile and account
	plainWithWhoamis.command(supplied);

	// The flags of the Contexts `auth` reads: a command that uses the client parses them, and so does `api`.
	const me = defineCommand("me")
		.use(api.client)
		.action(({ flags }) => {
			type _Flag = Expect<Equal<typeof flags.profile, string | undefined>>;
		});
	// @ts-expect-error -- a command that consumes the client outside the service needs a provider
	void run(supplied.add(me), ["me"]);
	const flagged = api.command(supplied.add(me));
	void run(flagged, ["api"], { args: { path: "/x" }, flags: { profile: "work" } });
	void run(flagged, ["me"], { flags: { profile: "work" } });
	// `api preview` sets up no Context, so it does not.
	void run(
		flagged,
		["api", "preview"],
		// @ts-expect-error -- `api preview` has no `--profile`
		{ args: { target: ["/x"] }, flags: { profile: "work" } },
	);

	const extras = [region];
	const trailing = defineApi({ spec, baseUrl, command: apiCommand })
		.use(account, ...extras, profile)
		.auth(async () => undefined);
	const mounted = trailing.command(
		defineCommand("acme")
			.provide(account(), region(), profile())
			.add(defineCommand("read").use(trailing.client)),
	);
	void run(mounted, ["api"], { args: { path: "/x" }, flags: { profile: "work" } });
	void run(mounted, ["read"], { flags: { profile: "work" } });

	// The factories of a named array `.use()`d before `.auth()` count too.
	const head = defineContext("head").setup(() => 1);
	const more = [profile];
	const spread = plain.use(head, ...more).auth(async ({ ctx }) => {
		await ctx.profile;
	});
	const withHead = defineCommand("acme").provide(head());
	const complete = withHead.provide(profile());
	complete.extend(spread.extension);
	void execute(spread.command(complete));
	void run(spread.command(complete), []);
	const parent = defineCommand("suite").add(spread.command(withHead));
	// @ts-expect-error -- the missing profile must be forwarded to the parent
	void run(parent, []);
	void run(parent.provide(profile()), []);
	const grouped = spread.add("tools", purge).command(complete);
	// @ts-expect-error -- the spread cannot hide the added command's region
	void run(defineCommand("suite").add(grouped), []);
	void run(defineCommand("suite").provide(region()).add(grouped), []);
	const incompleteSpread = defineCommand("acme").provide(head()).extend(spread.extension);
	// @ts-expect-error -- FIX_MISSING_DEPENDENCY: `profile`, of the spread array
	void run(incompleteSpread, []);

	defineApi({ spec, baseUrl })
		.use(profile)
		.use(region)
		.auth(async ({ ctx }) => ({ authorization: `${await ctx.profile}-${await ctx.region}` }));
	// Only Context factories: an Extension's Contexts are not readable in `auth`.
	defineApi({ spec, baseUrl })
		.use(confirmation)
		.auth(async ({ ctx }) => {
			// @ts-expect-error -- `confirm` comes from an Extension
			await ctx.confirm;
		});
	// Each `.auth()` reads the `.use()`s before it, not those after it.
	defineApi({ spec, baseUrl })
		.auth(async ({ ctx }) => {
			// @ts-expect-error -- `profile` is `.use()`d after this `.auth()`
			await ctx.profile;
		})
		.use(profile)
		.auth(async ({ ctx }) => {
			await ctx.profile;
		});

	// `bearerAuth()`'s resolver reads them too; the plain case needs no `.use()` nor `.provide()`.
	defineApi({ spec, baseUrl })
		.use(profile)
		.auth(
			bearerAuth(async ({ ctx, signal, baseUrl: url }) =>
				login.profile(await ctx.profile).token({ signal, baseUrl: url }),
			),
		);
	const simple = defineApi({ spec, baseUrl }).auth(bearerAuth(login.token));
	void run(simple.command("acme"), []);
	defineApi({ spec, baseUrl }).auth(
		// @ts-expect-error -- `profile` is not `.use()`d before
		bearerAuth(async ({ ctx }) => ({ value: String(await ctx.profile) })),
	);
}

function _typecheckTypedNames() {
	defineApi({ id: "acme", spec, baseUrl })
		.each((op) => {
			type _Id = Expect<Equal<typeof op.id, keyof AcmeOperations>>;
			// A rule names parameters of any operation; those an operation lacks are ignored.
			return { flagName: { anything: "x" } };
		})
		.override({
			getUser: {
				expect: { method: "GET", path: "/users/{id}" },
				flagName: { expand: "full", "X-Request-Id": "request-id" },
				positional: ["id"],
				bind: { "X-Request-Id": () => "r1" },
			},
			// A top-level body property is named like a parameter.
			createUser: { flagName: { email: "mail" }, bind: { name: () => "Ada" } },
		})
		.override({
			// @ts-expect-error -- not an operationId of acme
			getUsr: { name: "get" },
		})
		// @ts-expect-error -- not a parameter of getUser
		.override({ getUser: { flagName: { nope: "x" } } })
		// @ts-expect-error -- a body property is not positional
		.override({ createUser: { positional: ["name"] } })
		// @ts-expect-error -- not a parameter of listUsers
		.override({ listUsers: { bind: { id: () => "1" } } });
}

function _typecheckUntypedNames() {
	defineApi({ spec, baseUrl })
		.each((op) => {
			type _Id = Expect<Equal<typeof op.id, string>>;
			return undefined;
		})
		.override({ anything: { flagName: { any: "x" }, positional: ["id"], bind: { x: () => "1" } } });
}
