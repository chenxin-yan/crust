import { at, defineCommand, defineContext, run, execute } from "../../src/index.ts";
import type { AnyContextFactory, FlagsDef } from "../../src/index.ts";
import { apiClient, bearerAuth } from "../../src/openapi/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

const spec = new URL("./billing.openapi.jsonc", import.meta.url);
const baseUrl = "https://api.example.com";

function _typecheckConditionalUse(enabled: boolean) {
	const profile = defineContext("profile").setup(() => "work");
	const region = defineContext("region").setup(() => "eu");
	const client = apiClient({
		spec,
		baseUrl,
		use: enabled ? [profile] : [],
		auth: async ({ ctx }) => {
			// @ts-expect-error -- the empty branch has no profile, even when the host provides it
			(await ctx.profile).toUpperCase();
			return "profile" in ctx ? { authorization: (await ctx.profile).toUpperCase() } : undefined;
		},
	});
	void execute(defineCommand("tool").provide(profile()).extend(client));
	// @ts-expect-error -- the host must cover both branches
	void execute(defineCommand("tool").extend(client));

	apiClient({
		spec,
		baseUrl,
		use: enabled ? [region, profile] : [region],
		auth: bearerAuth(async ({ ctx }) => {
			type _Region = Expect<Equal<Awaited<typeof ctx.region>, string>>;
			// @ts-expect-error -- only region is guaranteed
			await ctx.profile;
			return { value: "profile" in ctx ? await ctx.profile : await ctx.region };
		}),
	});

	const profiles = enabled ? [profile] : [];
	apiClient({
		spec,
		baseUrl,
		use: [...profiles, region],
		auth: async ({ ctx }) => {
			type _Profile = Expect<Equal<Awaited<typeof ctx.profile>, string | undefined>>;
			return { authorization: (await ctx.profile) ?? (await ctx.region).toUpperCase() };
		},
	});
	// @ts-expect-error -- a possibly nonempty use list still requires auth
	apiClient({ spec, baseUrl, use: enabled ? [profile] : [] });
}

function _typecheckConditionalFlags(enabled: boolean, many: Array<AnyContextFactory>) {
	const profile = defineContext("profile")
		.flags({ profile: { type: "string", default: "work", description: "Account" } })
		.setup(({ flags }) => flags.profile);
	const region = defineContext("region")
		.flags({ region: { type: "string", default: "eu", description: "Region" } })
		.setup(({ flags }) => flags.region);
	const options = { spec, baseUrl, auth: () => undefined };
	const conditional = apiClient({ ...options, use: enabled ? [profile] : [] });
	const only = defineCommand("tool")
		.provide(profile())
		.extend(conditional)
		.use(conditional)
		.action(({ flags }) => {
			type _Profile = Expect<Equal<typeof flags.profile, string | undefined>>;
		});

	void run(only, []);
	// @ts-expect-error -- a conditional flag is not guaranteed to be accepted
	void run(only, [], { flags: { profile: "work" } });
	// @ts-expect-error -- optional keys do not open the flag set
	void run(only, [], { flags: { unknown: 5 } });
	// @ts-expect-error -- profile is never numeric
	void run(only, [], { flags: { profile: 5 } });

	const client = apiClient({ ...options, use: enabled ? [region, profile] : [region] });
	const app = defineCommand("tool")
		.provide(profile(), region())
		.extend(client)
		.use(client)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
			// @ts-expect-error -- no default is installed when the client skips profile
			flags.profile.toUpperCase();
		});
	// @ts-expect-error -- the command may not accept --profile
	void run(app, [], { flags: { profile: "work" } });
	void run(app, [], { flags: { region: "eu" } });
	void run(app, []);

	const token = defineContext("token")
		.flags({ token: { type: "string", required: true, description: "Token" } })
		.setup(({ flags }) => flags.token);
	const maybeRequired = apiClient({ ...options, use: enabled ? [region, token] : [region] });
	const optional = defineCommand("tool")
		.provide(token(), region())
		.extend(maybeRequired)
		.use(maybeRequired);
	void run(optional, []);
	// @ts-expect-error -- only the selected branch accepts the required flag
	void run(optional, [], { flags: { token: "x" } });

	const ci = defineContext("ci")
		.flags({ profile: { type: "string", description: "Account" } })
		.setup(({ flags }) => flags.profile);
	const shared = apiClient({ ...options, use: enabled ? [profile] : [ci] });
	defineCommand("tool")
		.use(shared)
		.action(({ flags }) => {
			type _Profile = Expect<Equal<typeof flags.profile, string | undefined>>;
		});
	const open = apiClient({ ...options, use: [region, ...many] });
	defineCommand("tool")
		.use(open)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
		});
	const profiles = enabled ? [profile] : [];
	const spread = apiClient({ ...options, use: [...profiles, region] });
	defineCommand("tool")
		.use(spread)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
			type _Profile = Expect<Equal<typeof flags.profile, string | undefined>>;
		});
}

function _typecheckFlagAlternatives(enabled: boolean, extra: FlagsDef) {
	const options = { spec, baseUrl, auth: () => undefined };
	const region = defineContext("region")
		.flags({ region: { type: "string", required: true, description: "Region" } })
		.setup(() => 1);
	const dynamic = defineContext("dynamic")
		.flags(extra)
		.setup(() => 1);
	const mixed = apiClient({ ...options, use: [region, dynamic] });
	const fixed = defineCommand("tool")
		.provide(region(), dynamic())
		.extend(mixed)
		.use(mixed)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
		});
	void run(fixed, [], { flags: { region: "eu", extra: true } });
	// @ts-expect-error -- the open record does not make region optional
	void run(fixed, []);
	// @ts-expect-error -- the known flag still requires a string
	void run(fixed, [], { flags: { region: 5 } });

	const account = defineContext("account")
		.flags({ account: { type: "string", required: true, description: "Account" } })
		.setup(() => 1);
	const choice = apiClient({ ...options, use: enabled ? [region] : [account] });
	const app = defineCommand("tool").provide(region(), account()).extend(choice).use(choice);
	// @ts-expect-error -- neither branch permits empty input
	void run(app, []);
	// @ts-expect-error -- the same requirement applies through a handle
	void at(app, []).run();

	const alpha = defineContext("alpha")
		.flags({ scope: { type: "string", default: "test", description: "Scope" } })
		.setup(() => 1);
	const beta = defineContext("beta")
		.flags({ scope: { type: "number", default: 42, description: "Scope" } })
		.setup(() => 1);
	const use = enabled ? [alpha] : [beta];
	const widened = apiClient({ ...options, use });
	defineCommand("tool")
		.use(widened)
		.action(({ flags }) => {
			type _Scope = Expect<Equal<typeof flags.scope, string | number | undefined>>;
		});
}

function _typecheckClient() {
	const region = defineContext("region")
		.flags({ region: { type: "string", default: "eu" } })
		.setup(({ flags }) => flags.region);
	const profile = defineContext("profile")
		.use(region)
		.flags({ profile: { type: "string", description: "Account to use" } })
		.setup(({ flags }) => flags.profile);
	// The billing and acme specs are registered in define-api.variance.test-d.ts.
	const client = apiClient({
		id: "billing",
		spec,
		baseUrl,
		use: [profile],
		auth: bearerAuth(async ({ ctx }) => {
			type _Profile = Expect<Equal<Awaited<typeof ctx.profile>, string | undefined>>;
			// @ts-expect-error -- the client cannot read itself
			const _api = ctx.api;
			return { value: (await ctx.profile) ?? "default" };
		}),
	});
	const invoice = defineCommand("invoice")
		.use(client)
		.action(async ({ ctx, flags }) => {
			type _Profile = Expect<Equal<typeof flags.profile, string | undefined>>;
			type _Region = Expect<Equal<typeof flags.region, string>>;
			// @ts-expect-error -- only the client reads the profile Context
			const _profile = ctx.profile;
			const api = await ctx.api;
			const result = await api.call("getInvoice", { path: { invoice: "42" } });
			type _Invoice = Expect<Equal<typeof result, { total: number }>>;
			// @ts-expect-error -- missing the required path parameter
			await api.call("getInvoice");
			// @ts-expect-error -- an operation of the other spec
			await api.call("getUser", { path: { id: "42" } });
			const response = await api.fetch("/invoices");
			type _Response = Expect<Equal<typeof response, Response>>;
		});
	const app = defineCommand("tool").provide(profile(), region()).extend(client).add(invoice);
	void run(app, ["invoice"], { flags: { profile: "work", region: "eu" } });
	// @ts-expect-error -- transitive flags keep their declared input type
	void run(app, ["invoice"], { flags: { region: 1 } });
	// @ts-expect-error -- no raw command
	void run(app, ["api"]);
	// @ts-expect-error -- auth needs a profile provider
	void execute(defineCommand("tool").extend(client));

	// @ts-expect-error -- only auth consumes Contexts
	apiClient({ spec, baseUrl, use: [profile] });
	// @ts-expect-error -- a typed auth dependency must be declared at runtime too
	apiClient<"billing", [typeof profile]>({ spec, baseUrl, auth: () => undefined });

	const plain = apiClient({ spec, baseUrl });
	defineCommand("plain")
		.use(plain)
		.action(async ({ ctx }) => {
			const result = await (await ctx.api).call("anyOperation");
			type _Untyped = Expect<Equal<typeof result, unknown>>;
		});
}
