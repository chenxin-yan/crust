import { defineContext } from "../../src/api/context.ts";
import type { AnyContextFactory, ContextFactory, FactoryValueOf } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineFlag } from "../../src/api/flags.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { execute } from "../../src/command/execute-invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { Equal, Expect } from "../support/helpers.ts";

const apiKey = defineFlag({ type: "string", short: "k", aliases: ["token"] });
const config = defineContext("config").setup(() => ({ url: "memory://" }));
// A definition from untyped code.
declare const untyped: any;

// Compile-time regression checks; intentionally never invoked.
// A variadic read merges the owned flag types, not the provider list.
function _typecheckMergesOwnedFlagsFromMultipleContextReads() {
	const auth = defineContext("auth")
		.flags({ "api-key": apiKey })
		.setup(() => ({}));
	const format = defineFlag({ type: "string", choices: ["json", "text"] });
	const output = defineContext("output")
		.flags({ format })
		.setup(() => ({}));
	const supplied = defineCommand("cli").provide(auth(), output());
	type _NoFlags = Expect<Equal<keyof (typeof supplied)["_types"]["flags"], never>>;
	const app = supplied.use(auth, output);

	type _FlagKeys = Expect<Equal<keyof (typeof app)["_types"]["flags"], "api-key" | "format">>;
	type _ApiKey = Expect<Equal<(typeof app)["_types"]["flags"]["api-key"]["type"], "string">>;
	type _Format = Expect<Equal<(typeof app)["_types"]["flags"]["format"]["type"], "string">>;
}

function _typecheckChecksDependencyGraphsAtEveryCompositionBoundary() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => {
			// @ts-expect-error -- setup bags expose only declared Contexts
			const _logger = ctx.logger;
			return { url: (await ctx.config).url };
		});
	const fake = db.of({ url: "fake" });
	defineCommand("cli").provide(fake);
	defineCommand("cli").provide(db(), config());

	const command = defineCommand("run")
		.use(db)
		.action(async ({ ctx }) => {
			await ctx.db;
			// @ts-expect-error -- action bags expose only declared Contexts
			const _ctxLogger = ctx.logger;
		});
	defineCommand("cli").provide(config(), db()).add(command);

	const extension = defineExtension("typed-deps")
		.use(db)
		.preRun(async ({ ctx }) => {
			await ctx.db;
		});
	defineCommand("cli").provide(config(), db()).extend(extension);

	const widened: AnyContextFactory = config;
	// @ts-expect-error -- a widened factory's options are unknown, so it cannot be called
	widened(undefined);
	const needsOptions: AnyContextFactory = defineContext("needs").setup(
		(_input, options: { url: string }) => options.url,
	);
	// @ts-expect-error -- not even with no arguments: its options may be required
	needsOptions();
	// @ts-expect-error -- nor can it make a double: its value type is unknown, so no value is known to fit
	widened.of({ url: "postgres://" });
	defineCommand("cli").provide(config.of({ url: "postgres://" }));

	const _invalidCompositions = () => {
		// @ts-expect-error -- db's transitive dependency closure is unsatisfied
		void run(defineCommand("cli").provide(db()), []);
		// @ts-expect-error -- command dependencies are checked at invocation
		void run(defineCommand("cli").add(command), []);
		const plain = defineCommand("plain");
		// @ts-expect-error -- a conditional definition must satisfy both branches' demands
		void run(defineCommand("cli").add(Math.random() ? plain : command), []);
		const stringify = defineContext("toString").setup(() => () => "text");
		// @ts-expect-error -- an inherited method is not a provided Context
		void run(defineCommand("cli").add(defineCommand("print").use(stringify)), []);
		// @ts-expect-error -- and for each definition on its own: an `any` beside it hides nothing
		void run(defineCommand("cli").add(command, untyped), []);
		// @ts-expect-error -- Extension dependencies are checked at invocation
		void run(defineCommand("cli").extend(extension), []);
		const badProvide = defineExtension("bad-provide").provide(db());
		// @ts-expect-error -- Extension providers with unmet transitive deps are checked at invocation
		void run(defineCommand("cli").extend(badProvide), []);
		const badCommand = defineExtension("bad-command").add(command);
		// @ts-expect-error -- Extension-contributed command deps are checked at invocation
		void run(defineCommand("cli").extend(badCommand), []);
	};
}

function _typecheckBrandsInlineUseDemandsThatTheCallSiteDoesNotProvide() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => await ctx.config);

	// Satisfied demand (including db's transitive closure) composes cleanly.
	defineCommand("cli")
		.provide(config(), db())
		.add(
			defineCommand("query")
				.use(db)
				.action(async ({ ctx }) => {
					await ctx.db;
				}),
		);
	// A provided `.of()` value needs nothing, so db's config dependency is not demanded.
	defineCommand("cli")
		.provide(db.of({ url: "fake" }))
		.add(
			defineCommand("query")
				.use(db)
				.action(async ({ ctx }) => {
					await ctx.db;
				}),
		);

	const _invalidCompositions = () => {
		void run(
			// @ts-expect-error -- no provider satisfies this inline demand
			defineCommand("cli").add(
				defineCommand("query")
					.use(db)
					.action(() => {}),
			),
			[],
		);
		// @ts-expect-error -- .use() takes factories; instances belong to .provide()
		defineCommand("cli").provide(config(), db()).add(defineCommand("query").use(db()));
	};
}

// a callback reads only the Contexts its .use() names, which are what it demands
function _typecheckCallbacksReadOnlyTheContextsTheirUseNames() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => (await ctx.config).url);
	// Same name as the config db reads, another value type.
	const textConfig = defineContext("config").setup(() => "text");

	const readsDb = defineCommand("read")
		.use(db)
		.action(async ({ ctx }) => {
			await ctx.db;
			// @ts-expect-error -- config is db's dependency, not named by this .use()
			const _config = ctx.config;
		});
	// Only db is demanded, so another factory's config does not stand in for the read above.
	defineCommand("cli").provide(db.of("fake"), textConfig()).add(readsDb);

	const readsBoth = defineCommand("read")
		.use(db, config)
		.action(async ({ ctx }) => {
			type _Db = Expect<Equal<Awaited<typeof ctx.db>, string>>;
			type _Config = Expect<Equal<Awaited<typeof ctx.config>, { url: string }>>;
		});
	defineCommand("cli").provide(db.of("fake"), config()).add(readsBoth);

	defineExtension("reads-db")
		.use(db)
		.preRun(async ({ ctx }) => {
			await ctx.db;
			// @ts-expect-error -- a hook reads what its Extension's .use() names, too
			const _ctxConfig = ctx.config;
		});
	defineExtension("reads-both")
		.use(db, config)
		.preRun(async ({ ctx }) => {
			type _Db = Expect<Equal<Awaited<typeof ctx.db>, string>>;
			type _Config = Expect<Equal<Awaited<typeof ctx.config>, { url: string }>>;
		});

	const _invalidCompositions = () => {
		// @ts-expect-error -- naming config demands it: another factory's config does not fit
		defineCommand("cli").provide(db.of("fake"), textConfig()).add(readsBoth);
	};
}

function _typecheckUseTakesAnExtensionForTheContextsItProvides() {
	const greeter = defineContext("greeter").setup(() => (name: string) => `hi ${name}`);
	const greeting = defineExtension("greeting")
		.provide(greeter())
		.factory((extension) => extension);
	const viaFactory = defineCommand("hello")
		.use(greeting)
		.action(async ({ ctx }) => {
			type _Greeter = Expect<Equal<Awaited<typeof ctx.greeter>, (name: string) => string>>;
		});
	const viaInstance = defineCommand("hey")
		.use(config, greeting())
		.action(async ({ ctx }) => {
			type _Greeter = Expect<Equal<Awaited<typeof ctx.greeter>, (name: string) => string>>;
			type _Config = Expect<Equal<Awaited<typeof ctx.config>, { url: string }>>;
		});

	defineCommand("cli").provide(config()).extend(greeting()).add(viaFactory, viaInstance);
	defineCommand("cli")
		.extend(greeting())
		.add(
			defineCommand("inline")
				.use(greeting)
				.action(async ({ ctx }) => {
					await ctx.greeter;
				}),
		);

	const _invalidCompositions = () => {
		// @ts-expect-error -- the Extension providing greeter is not installed
		void run(defineCommand("cli").add(viaFactory), []);
		void run(
			// @ts-expect-error -- inline commands retain the same Extension requirement
			defineCommand("cli").add(
				defineCommand("inline")
					.use(greeting)
					.action(() => {}),
			),
			[],
		);
		// @ts-expect-error -- an Extension's own Contexts do not satisfy the command's other demands
		void run(defineCommand("cli").extend(greeting()).add(viaInstance), []);
	};
}

function _typecheckKeepsUseBrandParityForDefineCommandAtAddAndExtend() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => await ctx.config);
	const query = defineCommand("query")
		.use(db)
		.action(async ({ ctx }) => {
			await ctx.db;
		});
	const carrier = defineExtension("carrier").add(query);

	defineCommand("cli").provide(config(), db()).add(query);
	defineCommand("cli").provide(config(), db()).extend(carrier);

	// A provided `.of()` value needs nothing, so db's config dependency is not demanded.
	defineCommand("cli")
		.provide(db.of({ url: "fake" }))
		.add(query);
	defineCommand("cli")
		.provide(db.of({ url: "fake" }))
		.extend(carrier);
}

// infers options, ctx, flags, and the value together from one fluent chain
function _typecheckInfersOptionsCtxFlagsAndValueTogether() {
	const logger = defineContext("logger").setup(() => ({ level: 1 }));
	const db = defineContext("db")
		.use(config)
		.sections({ title: "Config", body: "Configuration" })
		.flags({ "api-key": apiKey })
		.use(logger)
		.flags({ pool: { type: "number", default: 4 } })
		.setup(async ({ ctx, flags }, options: { schema: string }) => {
			type _Key = Expect<Equal<(typeof flags)["api-key"], string | undefined>>;
			type _Pool = Expect<Equal<typeof flags.pool, number>>;
			type _Config = Expect<Equal<Awaited<typeof ctx.config>, { url: string }>>;
			type _Logger = Expect<Equal<Awaited<typeof ctx.logger>, { level: number }>>;
			// @ts-expect-error -- setup bags expose only chained .use() Contexts
			const _cache = ctx.cache;
			return { url: (await ctx.config).url, schema: options.schema, pool: flags.pool };
		});
	type _Options = Expect<Equal<Parameters<typeof db>, [options: { schema: string }]>>;
	type _Value = Expect<
		Equal<Parameters<typeof db.of>[0], { url: string; schema: string; pool: number }>
	>;
	const app = defineCommand("cli")
		.provide(config(), logger(), db({ schema: "public" }))
		.use(db);
	type _OwnedFlags = Expect<Equal<keyof (typeof app)["_types"]["flags"], "api-key" | "pool">>;
	const _invalid = () => {
		// @ts-expect-error -- db's transitive closure includes every chained .use() factory
		void run(defineCommand("cli").provide(config(), db({ schema: "public" })), []);
		// @ts-expect-error -- options are typed by the annotated setup parameter
		db({ schema: 1 });
	};
}

function _typecheckInfersFactoryOptionsFromTheSecondSetupParameter() {
	const none = defineContext("none").setup(() => 1);
	none();
	none(undefined);
	type _None = Expect<Equal<typeof none, ContextFactory<"none", void, number>>>;

	const required = defineContext("required").setup((_input, options: { url: string }) => options);
	required({ url: "x" });
	type _Required = Expect<Equal<Parameters<typeof required>, [options: { url: string }]>>;

	const optional = defineContext("optional").setup((_input, options?: { url: string }) => options);
	optional();
	optional({ url: "x" });

	const defaulted = defineContext("defaulted").setup(
		(_input, options: { url: string } = { url: "x" }) => options.url,
	);
	defaulted();
	defaulted({ url: "y" });

	// Context policy: options may be omitted whenever their type accepts undefined.
	const union = defineContext("union").setup((_input, options: string | undefined) => options);
	union();
	union("x");

	const _invalid = () => {
		// @ts-expect-error -- required options must be passed
		required();
		// @ts-expect-error -- no-option factories take no options
		none(1);
		// @ts-expect-error -- a Context factory takes at most one options value
		defineContext("pair").setup((_input, first: string, second: number) => first + second);
	};

	const _widened: AnyContextFactory = required;
	const _exact: ContextFactory<"required", { url: string }, { url: string }> = required;
}

// keeps fluent builders immutable and checks owned flags across chained calls
function _typecheckKeepsBuildersImmutableAndChecksChainedFlags() {
	const base = defineContext("auth").flags({ "api-key": apiKey });
	const withRegion = base.flags({ region: { type: "string" } });
	const withTrace = base.flags({ trace: { type: "boolean" } });
	withRegion.setup(({ flags }) => {
		const _region = flags.region;
		// @ts-expect-error -- sibling branch flags never leak
		const _trace = flags.trace;
	});
	withTrace.setup(({ flags }) => {
		const _flagsTrace = flags.trace;
		// @ts-expect-error -- sibling branch flags never leak
		const _flagsRegion = flags.region;
	});
}

// accepts widened and empty .use() spreads with open dependency closures
function _typecheckAcceptsWidenedAndEmptyUseSpreads(
	deps: ReadonlyArray<AnyContextFactory>,
	one: AnyContextFactory,
) {
	const dynamic = defineContext("dynamic")
		.use(...deps)
		.setup(async ({ ctx }) => ctx.anything);
	// Open closures are checked by the runtime availability check at composition.
	defineCommand("cli").provide(dynamic());

	// A widened factory's value is unknown, not the `never` its `.of()` takes.
	type _Value = Expect<Equal<FactoryValueOf<AnyContextFactory>, unknown>>;
	type _None = Expect<Equal<FactoryValueOf<never>, never>>;
	defineContext("one")
		.use(one)
		.setup(async ({ ctx }) => {
			type _Used = Expect<Equal<Awaited<typeof ctx.anything>, unknown>>;
		});

	const empty = defineContext("empty")
		.use()
		.setup(() => 1);
	defineCommand("cli").provide(empty());

	// Widened dependencies may own any flags, so commands that use the Context accept open flags.
	const owned = defineContext("owned")
		.flags({ "api-key": apiKey })
		.use(...deps)
		.setup(() => 1);
	const user = defineCommand("user").use(owned);
	const app = defineCommand("cli").provide(owned()).add(user);
	void run(app, ["user"], { flags: { "api-key": "k", anything: "x" } });
}

function _typecheckChecksLiteralContextSections() {
	const man = "man";
	defineContext("env")
		.sections({ title: "Environment", body: "APP_TOKEN" })
		.setup(() => 1);
	defineContext("env")
		.sections({ title: "Env", body: "x", only: [man] })
		.setup(() => 1);
	// @ts-expect-error -- only and except are mutually exclusive
	defineContext("env").sections({ title: "Env", body: "x", only: [man], except: [man] });
	const sections = [{ title: "Env", body: "x" }];
	const env = defineContext("env")
		.sections(...sections)
		.sections()
		.setup(() => "value");
	type _Value = Expect<Equal<Awaited<ReturnType<ReturnType<typeof env>["setup"]>>, string>>;
}

// .use(extension) types the flags of the provided Contexts' setup dependencies, value or factory
function _typecheckTypesTransitiveFlagsOfExtensionUseSources() {
	const regionConfig = defineContext("config")
		.flags({ region: { type: "string", required: true } })
		.setup(({ flags }) => flags.region);
	const api = defineContext("api")
		.use(regionConfig)
		.setup(async ({ ctx }) => `api:${await ctx.config}`);
	const value = defineExtension("api").provide(api());
	const factory = value.factory((extension) => extension);
	const byValue = defineCommand("value")
		.use(value)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
		});
	const byFactory = defineCommand("factory")
		.use(factory)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
		});
	const app = defineCommand("cli")
		.provide(regionConfig())
		.extend(factory())
		.add(byValue, byFactory);
	void run(app, ["value"], { flags: { region: "eu" } });
	void run(app, ["factory"], { flags: { region: "eu" } });
}

// types Context-owned flags only on commands that parse them
function _typecheckTypesContextFlagsAtUseSites() {
	const region = defineFlag({ type: "string" });
	const flaggedConfig = defineContext("config")
		.flags({ region })
		.setup(() => 1);
	const api = defineContext("api")
		.use(flaggedConfig)
		.flags({ "api-key": apiKey })
		.setup(() => 1);
	const deploy = defineCommand("deploy")
		.use(api)
		.action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string | undefined>>;
			type _ApiKey = Expect<Equal<(typeof flags)["api-key"], string | undefined>>;
		});
	const status = defineCommand("status");
	const app = defineCommand("cli")
		.provide(flaggedConfig(), api())
		.add(deploy, status)
		.add(defineCommand("inline").use(api));
	void run(app, ["deploy"], { flags: { region: "eu", "api-key": "k" } });
	void run(app, ["inline"], { flags: { region: "eu", "api-key": "k" } });
	// @ts-expect-error -- status does not use api, so it does not parse its flags
	void run(app, ["status"], { flags: { "api-key": "k" } });

	const confirm = defineContext("confirm")
		.flags({ yes: { type: "boolean" } })
		.setup(() => true);
	const provided = defineExtension("provided").provide(confirm());
	const hooked = defineExtension("hooked").use(confirm).provide(confirm());
	const providedApp = defineCommand("cli")
		.extend(provided)
		.add(status)
		.add(defineCommand("inline").use(provided));
	// @ts-expect-error -- extending a provider does not declare a root read
	void run(providedApp, [], { flags: { yes: true } });
	void run(providedApp, ["inline"], { flags: { yes: true } });
	// @ts-expect-error -- an Extension-provided Context's flags reach only commands that use it
	void run(providedApp, ["status"], { flags: { yes: true } });
	// The flags of a Context the hooks use reach every command.
	void run(defineCommand("cli").extend(hooked).add(status), ["status"], { flags: { yes: true } });

	// Explicit reads work even if the provider Extension is attached later.
	const early = defineCommand("cli")
		.add(defineCommand("group").use(provided).add(status).add(defineCommand("leaf").use(provided)))
		.extend(provided);
	void run(early, ["group"], { flags: { yes: true } });
	void run(early, ["group", "leaf"], { flags: { yes: true } });
	// @ts-expect-error -- the reusable status below the inline group does not use confirm
	void run(early, ["group", "status"], { flags: { yes: true } });
	const inherited = defineCommand("cli")
		.provide(flaggedConfig(), api())
		.add(defineCommand("group").use(api).add(status));
	void run(inherited, ["group"], { flags: { "api-key": "k" } });
	// @ts-expect-error -- status does not use api
	void run(inherited, ["group", "status"], { flags: { "api-key": "k" } });

	// A use site parses only the declared Contexts' flags; a same-name provider adding one is a
	// runtime DEFINITION error, so it never joins the input.
	const offlineApi = defineContext("api")
		.flags({ offline: { type: "boolean", required: true } })
		.setup(() => 1);
	const usesApi = defineCommand("uses").use(api);
	const swapped = defineCommand("cli").provide(flaggedConfig(), offlineApi()).add(usesApi);
	void run(swapped, ["uses"], { flags: { "api-key": "k" } });
	// @ts-expect-error -- "offline" is not a declared flag of the used Context
	void run(swapped, ["uses"], { flags: { "api-key": "k", offline: true } });

	// Same-name factories owning the same flags (the only ones a provider may replace) type the
	// shared flag as declared, batched, chained, provided, or through an Extension's hooks.
	const firstMode = defineContext("mode")
		.flags({ mode: { type: "string", default: "a" } })
		.setup(() => 1);
	const secondMode = defineContext("mode")
		.flags({ mode: { type: "string", default: "a" } })
		.setup(() => 2);
	const batched = defineCommand("batched")
		.use(firstMode, secondMode)
		.action(({ flags }) => {
			type _Mode = Expect<Equal<typeof flags.mode, string>>;
		});
	const chained = defineCommand("chained")
		.use(firstMode)
		.use(secondMode)
		.provide(secondMode())
		.action(({ flags }) => {
			type _Mode = Expect<Equal<typeof flags.mode, string>>;
		});
	const modeApp = defineCommand("cli")
		.provide(secondMode())
		.add(batched, chained)
		.add(defineCommand("inline").use(firstMode));
	void run(modeApp, ["batched"], { flags: { mode: "x" } });
	void run(modeApp, ["chained"], { flags: { mode: "x" } });
	void run(modeApp, ["inline"], { flags: { mode: "x" } });
	const modeExtension = defineExtension("mode").provide(secondMode()).use(firstMode);
	void run(defineCommand("cli").extend(modeExtension), [], { flags: { mode: "x" } });

	// A conditional dependency's flags stay beside the Context's own, as either alternative.
	const a = defineContext("a")
		.flags({ a: { type: "string" } })
		.setup(() => 1);
	const b = defineContext("b")
		.flags({ b: { type: "string" } })
		.setup(() => 1);
	const dependency = Math.random() > 0.5 ? a : b;
	const keyed = defineContext("keyed")
		.flags({ key: { type: "string" } })
		.use(dependency)
		.setup(() => 1);
	defineCommand("keyed")
		.use(keyed)
		.action(({ flags }) => {
			type _Flags = Expect<
				Equal<
					typeof flags,
					| { key: string | undefined; a: string | undefined }
					| { key: string | undefined; b: string | undefined }
				>
			>;
		});

	// A widened dependency list may hold any of its flag-owning factories, so its flags stay open.
	const deps: ReadonlyArray<typeof a | typeof b> = [a, b];
	const widened = defineContext("widened")
		.flags({ key: { type: "string" } })
		.use(...deps)
		.setup(() => 1);
	defineCommand("widened")
		.use(widened)
		.action(({ flags }) => {
			type _Key = Expect<Equal<typeof flags.key, string | undefined>>;
			type _Dependency = Expect<Equal<(typeof flags)["a"], unknown>>;
		});

	// A command may provide a flag-owning Context it uses.
	defineCommand("local").use(flaggedConfig).provide(flaggedConfig());
}

function _typecheckDemandsTheUnionOfBranchDepsFromAConditionalDeclaration(choose: boolean) {
	const a = defineContext("a").setup(() => "a-value");
	const b = defineContext("b").setup(() => "b-value");
	const either = defineCommand("either").defer((cmd) =>
		choose
			? cmd.use(a).action(async ({ ctx }) => await ctx.a)
			: cmd.use(b).action(async ({ ctx }) => await ctx.b),
	);

	void run(defineCommand("cli").provide(a(), b()).add(either), []);
	// @ts-expect-error -- neither branch's demand is provided
	void run(defineCommand("cli").add(either), []);
	// @ts-expect-error -- a provider for only one possible branch is insufficient
	void run(defineCommand("cli").provide(a()).add(either), []);
}

function _typecheckOfValueStandsInForTheRealInstance() {
	const engine = defineContext("engine")
		.use(config)
		.setup(async ({ ctx }) => ({ url: (await ctx.config).url }));
	const make = (instance: ReturnType<typeof engine>) =>
		defineCommand("cli").provide(config()).provide(instance);
	make(engine());
	make(engine.of({ url: "fake" }));
	// @ts-expect-error -- a real instance needs config, which an `.of()` slot does not promise
	const _reverse: ReturnType<typeof engine.of> = engine();

	const list = defineCommand("list")
		.use(engine)
		.action(async ({ ctx }) => (await ctx.engine).url);
	const app = defineCommand("cli")
		.provide(engine.of({ url: "fake" }))
		.add(list);
	// @ts-expect-error -- a real engine still needs config where it is provided
	void run(defineCommand("cli").provide(engine()).add(list), []);

	// `provide` replaces a Context for one invocation and takes any Context instance.
	void run(app, ["list"], {}, { provide: [engine.of({ url: "double" })] });
	// @ts-expect-error -- `.of()` types the double's value by its Context
	void run(app, ["list"], {}, { provide: [engine.of({ url: 1 })] });
	// Additional Contexts are accepted without changing the action’s inferred types.
	void run(app, ["list"], {}, { provide: [config.of({ url: "x" })] });
	// @ts-expect-error -- only a Context instance replaces one
	void run(app, ["list"], {}, { provide: [{ name: "engine" }] });

	// A Context a command provides itself.
	const local = defineContext("local").setup(() => 1);
	const own = defineCommand("cli").add(
		defineCommand("work")
			.provide(local())
			.use(local)
			.action(async ({ ctx }) => (await ctx.local) + 1),
	);
	void run(own, ["work"], {}, { provide: [local.of(2)] });
	void execute(own, { provide: [local.of(2)] });
}
