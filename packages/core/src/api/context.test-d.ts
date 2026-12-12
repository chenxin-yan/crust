import type { Equal, Expect } from "../../tests/helpers.ts";
import { Crust, defineCommand } from "../command/crust.ts";
import { run } from "../command/run-invocation.ts";
import { defineContext } from "./context.ts";
import type { AnyContextFactory, ContextFactory, FactoryValueOf } from "./context.ts";
import { defineExtension } from "./extension.ts";
import { defineFlag } from "./flags.ts";

const apiKey = defineFlag({ type: "string", short: "k", aliases: ["token"] });
const config = defineContext("config").setup(() => ({ url: "memory://" }));
// A definition from untyped code.
declare const untyped: any;

// Compile-time regression checks; intentionally never invoked.
// merges owned flag types from multiple Contexts in one provide call
function _typecheckMergesOwnedFlagTypesFromMultipleContextsInOneProvideCall() {
	const auth = defineContext("auth")
		.flags({ "api-key": apiKey })
		.setup(() => ({}));
	const format = defineFlag({ type: "string", choices: ["json", "text"] });
	const output = defineContext("output")
		.flags({ format })
		.setup(() => ({}));
	const app = new Crust("cli").provide(auth(), output());

	type _FlagKeys = Expect<Equal<keyof (typeof app)["_types"]["flags"], "api-key" | "format">>;
	type _ApiKey = Expect<Equal<(typeof app)["_types"]["flags"]["api-key"]["type"], "string">>;
	type _Format = Expect<Equal<(typeof app)["_types"]["flags"]["format"]["type"], "string">>;
}

// checks dependency graphs at every composition boundary
function _typecheckChecksDependencyGraphsAtEveryCompositionBoundary() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => {
			// @ts-expect-error -- setup bags expose only declared Contexts
			const _logger = ctx.logger;
			return { url: (await ctx.config).url };
		});
	const fake = db.of({ url: "fake" });
	new Crust("cli").provide(fake);
	new Crust("cli").provide(db(), config());

	const command = defineCommand("run", (builder) =>
		builder.use(db).action(async ({ ctx }) => {
			await ctx.db;
			// @ts-expect-error -- action bags expose only declared Contexts
			const _ctxLogger = ctx.logger;
		}),
	);
	new Crust("cli").provide(config(), db()).add(command);

	const extension = defineExtension("typed-deps")
		.use(db)
		.preRun(async ({ ctx }) => {
			await ctx.db;
		});
	new Crust("cli").provide(config(), db()).extend(extension);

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
	new Crust("cli").provide(config.of({ url: "postgres://" }));

	const _invalidCompositions = () => {
		// @ts-expect-error -- db's transitive dependency closure is unsatisfied
		new Crust("cli").provide(db());
		// @ts-expect-error -- command dependencies are checked by .add()
		new Crust("cli").add(command);
		// @ts-expect-error -- and for each definition on its own: an `any` beside it hides nothing
		new Crust("cli").add(command, untyped);
		// @ts-expect-error -- Extension dependencies are checked by .extend()
		new Crust("cli").extend(extension);
		const badProvide = defineExtension("bad-provide").provide(db());
		// @ts-expect-error -- Extension providers with unmet transitive deps are checked by .extend()
		new Crust("cli").extend(badProvide);
		const badCommand = defineExtension("bad-command").add(command);
		// @ts-expect-error -- Extension-contributed command deps are checked by .extend()
		new Crust("cli").extend(badCommand);
	};
}

// brands inline .use() demands that the call site does not provide
function _typecheckBrandsInlineUseDemandsThatTheCallSiteDoesNotProvide() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => await ctx.config);

	// Satisfied demand (including db's transitive closure) composes cleanly.
	new Crust("cli").provide(config(), db()).command("query", (cmd) =>
		cmd.use(db).action(async ({ ctx }) => {
			await ctx.db;
		}),
	);
	// A provided `.of()` value needs nothing, so db's config dependency is not demanded.
	new Crust("cli").provide(db.of({ url: "fake" })).command("query", (cmd) =>
		cmd.use(db).action(async ({ ctx }) => {
			await ctx.db;
		}),
	);

	const _invalidCompositions = () => {
		// @ts-expect-error -- inline .use(db) demand is unmet at the call site
		new Crust("cli").command("query", (cmd) => cmd.use(db).action(() => {}));
		// @ts-expect-error -- .use() takes factories; instances belong to .provide()
		new Crust("cli").provide(config(), db()).command("query", (cmd) => cmd.use(db()));
	};
}

// a callback reads only the Contexts its .use() names, which are what it demands
function _typecheckCallbacksReadOnlyTheContextsTheirUseNames() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => (await ctx.config).url);
	// Same name as the config db reads, another value type.
	const textConfig = defineContext("config").setup(() => "text");

	const readsDb = defineCommand("read", (cmd) =>
		cmd.use(db).action(async ({ ctx }) => {
			await ctx.db;
			// @ts-expect-error -- config is db's dependency, not named by this .use()
			const _config = ctx.config;
		}),
	);
	// Only db is demanded, so another factory's config does not stand in for the read above.
	new Crust("cli").provide(db.of("fake"), textConfig()).add(readsDb);

	const readsBoth = defineCommand("read", (cmd) =>
		cmd.use(db, config).action(async ({ ctx }) => {
			type _Db = Expect<Equal<Awaited<typeof ctx.db>, string>>;
			type _Config = Expect<Equal<Awaited<typeof ctx.config>, { url: string }>>;
		}),
	);
	new Crust("cli").provide(db.of("fake"), config()).add(readsBoth);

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
		new Crust("cli").provide(db.of("fake"), textConfig()).add(readsBoth);
	};
}

// .use() takes an Extension or its factory for the Contexts it provides
function _typecheckUseTakesAnExtensionForTheContextsItProvides() {
	const greeter = defineContext("greeter").setup(() => (name: string) => `hi ${name}`);
	const greeting = defineExtension("greeting")
		.provide(greeter())
		.factory((extension) => extension);
	const viaFactory = defineCommand("hello", (cmd) =>
		cmd.use(greeting).action(async ({ ctx }) => {
			type _Greeter = Expect<Equal<Awaited<typeof ctx.greeter>, (name: string) => string>>;
		}),
	);
	const viaInstance = defineCommand("hey", (cmd) =>
		cmd.use(config, greeting()).action(async ({ ctx }) => {
			type _Greeter = Expect<Equal<Awaited<typeof ctx.greeter>, (name: string) => string>>;
			type _Config = Expect<Equal<Awaited<typeof ctx.config>, { url: string }>>;
		}),
	);

	new Crust("cli").provide(config()).extend(greeting()).add(viaFactory, viaInstance);
	new Crust("cli").extend(greeting()).command("inline", (cmd) =>
		cmd.use(greeting).action(async ({ ctx }) => {
			await ctx.greeter;
		}),
	);

	const _invalidCompositions = () => {
		// @ts-expect-error -- the Extension providing greeter is not extended at .add()
		new Crust("cli").add(viaFactory);
		// @ts-expect-error -- the Extension providing greeter is not extended at the inline call site
		new Crust("cli").command("inline", (cmd) => cmd.use(greeting).action(() => {}));
		// @ts-expect-error -- an Extension's own Contexts do not satisfy the command's other demands
		new Crust("cli").extend(greeting()).add(viaInstance);
	};
}

// keeps .use() brand parity for defineCommand at .add() and .extend()
function _typecheckKeepsUseBrandParityForDefineCommandAtAddAndExtend() {
	const db = defineContext("db")
		.use(config)
		.setup(async ({ ctx }) => await ctx.config);
	const query = defineCommand("query", (cmd) =>
		cmd.use(db).action(async ({ ctx }) => {
			await ctx.db;
		}),
	);
	const carrier = defineExtension("carrier").add(query);

	new Crust("cli").provide(config(), db()).add(query);
	new Crust("cli").provide(config(), db()).extend(carrier);

	// A provided `.of()` value needs nothing, so db's config dependency is not demanded.
	new Crust("cli").provide(db.of({ url: "fake" })).add(query);
	new Crust("cli").provide(db.of({ url: "fake" })).extend(carrier);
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
	const app = new Crust("cli").provide(config(), logger(), db({ schema: "public" }));
	type _OwnedFlags = Expect<Equal<keyof (typeof app)["_types"]["flags"], "api-key" | "pool">>;
	const _invalid = () => {
		// @ts-expect-error -- db's transitive closure includes every chained .use() factory
		new Crust("cli").provide(config(), db({ schema: "public" }));
		// @ts-expect-error -- options are typed by the annotated setup parameter
		db({ schema: 1 });
	};
}

// infers factory options from the optional second setup parameter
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
	new Crust("cli").provide(dynamic());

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
	new Crust("cli").provide(empty());

	// Widened dependencies may own any flags, so commands that use the Context accept open flags.
	const owned = defineContext("owned")
		.flags({ "api-key": apiKey })
		.use(...deps)
		.setup(() => 1);
	const user = defineCommand("user", (command) => command.use(owned));
	const app = new Crust("cli").provide(owned()).add(user);
	void run(app, ["user"], { flags: { "api-key": "k", anything: "x" } });
}

// checks literal Context sections like command sections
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
	const byValue = defineCommand("value", (command) =>
		command.use(value).action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
		}),
	);
	const byFactory = defineCommand("factory", (command) =>
		command.use(factory).action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string>>;
		}),
	);
	const app = new Crust("cli").provide(regionConfig()).extend(factory()).add(byValue, byFactory);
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
	const deploy = defineCommand("deploy", (command) =>
		command.use(api).action(({ flags }) => {
			type _Region = Expect<Equal<typeof flags.region, string | undefined>>;
			type _ApiKey = Expect<Equal<(typeof flags)["api-key"], string | undefined>>;
		}),
	);
	const status = defineCommand("status", (command) => command);
	const app = new Crust("cli")
		.provide(flaggedConfig(), api())
		.add(deploy, status)
		.command("inline", (command) => command);
	void run(app, ["deploy"], { flags: { region: "eu", "api-key": "k" } });
	void run(app, ["inline"], { flags: { region: "eu", "api-key": "k" } });
	// @ts-expect-error -- status does not use api, so it does not parse its flags
	void run(app, ["status"], { flags: { "api-key": "k" } });

	const confirm = defineContext("confirm")
		.flags({ yes: { type: "boolean" } })
		.setup(() => true);
	const provided = defineExtension("provided").provide(confirm());
	const hooked = defineExtension("hooked").use(confirm).provide(confirm());
	const providedApp = new Crust("cli")
		.extend(provided)
		.add(status)
		.command("inline", (command) => command);
	void run(providedApp, [], { flags: { yes: true } });
	void run(providedApp, ["inline"], { flags: { yes: true } });
	// @ts-expect-error -- an Extension-provided Context's flags reach only commands that use it
	void run(providedApp, ["status"], { flags: { yes: true } });
	// The flags of a Context the hooks use reach every command.
	void run(new Crust("cli").extend(hooked).add(status), ["status"], { flags: { yes: true } });

	// Inline commands added before `.extend()` parse Extension-provided Context flags too;
	// a reusable command below an inline one parses only what it uses.
	const early = new Crust("cli")
		.command("group", (command) => command.add(status).command("leaf", (leaf) => leaf))
		.extend(provided);
	void run(early, ["group"], { flags: { yes: true } });
	void run(early, ["group", "leaf"], { flags: { yes: true } });
	// @ts-expect-error -- the reusable status below the inline group does not use confirm
	void run(early, ["group", "status"], { flags: { yes: true } });
	const inherited = new Crust("cli")
		.provide(flaggedConfig(), api())
		.command("group", (command) => command.add(status));
	void run(inherited, ["group"], { flags: { "api-key": "k" } });
	// @ts-expect-error -- inline inheritance stops at the reusable status
	void run(inherited, ["group", "status"], { flags: { "api-key": "k" } });

	// A use site parses only the declared Contexts' flags; a same-name provider adding one is a
	// runtime DEFINITION error, so it never joins the input.
	const offlineApi = defineContext("api")
		.flags({ offline: { type: "boolean", required: true } })
		.setup(() => 1);
	const usesApi = defineCommand("uses", (command) => command.use(api));
	const swapped = new Crust("cli").provide(flaggedConfig(), offlineApi()).add(usesApi);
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
	const batched = defineCommand("batched", (command) =>
		command.use(firstMode, secondMode).action(({ flags }) => {
			type _Mode = Expect<Equal<typeof flags.mode, string>>;
		}),
	);
	const chained = defineCommand("chained", (command) =>
		command
			.use(firstMode)
			.use(secondMode)
			.provide(secondMode())
			.action(({ flags }) => {
				type _Mode = Expect<Equal<typeof flags.mode, string>>;
			}),
	);
	const modeApp = new Crust("cli")
		.provide(secondMode())
		.add(batched, chained)
		.command("inline", (command) => command.use(firstMode));
	void run(modeApp, ["batched"], { flags: { mode: "x" } });
	void run(modeApp, ["chained"], { flags: { mode: "x" } });
	void run(modeApp, ["inline"], { flags: { mode: "x" } });
	const modeExtension = defineExtension("mode").provide(secondMode()).use(firstMode);
	void run(new Crust("cli").extend(modeExtension), [], { flags: { mode: "x" } });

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
	defineCommand("keyed", (command) =>
		command.use(keyed).action(({ flags }) => {
			type _Flags = Expect<
				Equal<
					typeof flags,
					| { key: string | undefined; a: string | undefined }
					| { key: string | undefined; b: string | undefined }
				>
			>;
		}),
	);

	// A widened dependency list may hold any of its flag-owning factories, so its flags stay open.
	const deps: ReadonlyArray<typeof a | typeof b> = [a, b];
	const widened = defineContext("widened")
		.flags({ key: { type: "string" } })
		.use(...deps)
		.setup(() => 1);
	defineCommand("widened", (command) =>
		command.use(widened).action(({ flags }) => {
			type _Key = Expect<Equal<typeof flags.key, string | undefined>>;
			type _Dependency = Expect<Equal<(typeof flags)["a"], unknown>>;
		}),
	);

	// A command may provide a flag-owning Context it uses.
	defineCommand("local", (command) => command.use(flaggedConfig).provide(flaggedConfig()));
}

// demands the union of branch deps from a conditionally-returned recipe
function _typecheckDemandsTheUnionOfBranchDepsFromAConditionalRecipe(choose: boolean) {
	const a = defineContext("a").setup(() => "a-value");
	const b = defineContext("b").setup(() => "b-value");
	const either = defineCommand("either", (cmd) =>
		choose
			? cmd.use(a).action(async ({ ctx }) => await ctx.a)
			: cmd.use(b).action(async ({ ctx }) => await ctx.b),
	);

	new Crust("cli").provide(a(), b()).add(either);
	// @ts-expect-error -- neither branch's demand is provided
	new Crust("cli").add(either);
	new Crust("cli").command("either", (cmd) =>
		// @ts-expect-error -- an inline recipe is checked against the call site, which provides neither branch's demand
		choose
			? cmd.use(a).action(async ({ ctx }) => {
					await ctx.a;
				})
			: cmd.use(b).action(async ({ ctx }) => {
					await ctx.b;
				}),
	);
}

// an `.of()` value stands in for the real instance and demands no dependencies
function _typecheckOfValueStandsInForTheRealInstance() {
	const engine = defineContext("engine")
		.use(config)
		.setup(async ({ ctx }) => ({ url: (await ctx.config).url }));
	const make = (instance: ReturnType<typeof engine>) =>
		new Crust("cli").provide(config()).provide(instance);
	make(engine());
	make(engine.of({ url: "fake" }));
	const _real: ReturnType<typeof engine.of> = engine.of({ url: "fake" });
	// @ts-expect-error -- a real instance needs config, which an `.of()` slot does not promise
	const _reverse: ReturnType<typeof engine.of> = engine();

	const list = defineCommand("list", (cmd) =>
		cmd.use(engine).action(async ({ ctx }) => (await ctx.engine).url),
	);
	const app = new Crust("cli").provide(engine.of({ url: "fake" })).add(list);
	// @ts-expect-error -- a real engine still needs config where it is provided
	new Crust("cli").provide(engine()).add(list);

	// `provide` replaces a Context for one invocation and takes any Context instance.
	void run(app, ["list"], {}, { provide: [engine.of({ url: "double" })] });
	// @ts-expect-error -- `.of()` types the double's value by its Context
	void run(app, ["list"], {}, { provide: [engine.of({ url: 1 })] });
	// A name nothing provides is ignored at runtime.
	void run(app, ["list"], {}, { provide: [config.of({ url: "x" })] });
	// @ts-expect-error -- only a Context instance replaces one
	void run(app, ["list"], {}, { provide: [{ name: "engine" }] });

	// A Context a command provides itself.
	const local = defineContext("local").setup(() => 1);
	const own = new Crust("cli").command("work", (cmd) =>
		cmd.provide(local()).action(async ({ ctx }) => (await ctx.local) + 1),
	);
	void run(own, ["work"], {}, { provide: [local.of(2)] });
	void own.execute({ provide: [local.of(2)] });
}
