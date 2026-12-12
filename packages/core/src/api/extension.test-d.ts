import type { Equal, Expect } from "../../tests/helpers.ts";
import { Crust, defineCommand } from "../command/crust.ts";
import type { AnyCrust, RootCommandMeta } from "../command/crust.ts";
import { bindDefaults } from "../command/input-binding.ts";
import { run } from "../command/run-invocation.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
// The public entry's export, so that dropping it there fails the first check below.
import type { Extension as PublicExtension } from "../index.ts";
import type { CommandSection } from "../types.ts";
import { defineContext } from "./context.ts";
import type { AnyContextFactory } from "./context.ts";
import { defineExtension } from "./extension.ts";
import type {
	AnyExtension,
	UseSource,
	AnyExtensionFactory,
	Extension,
	ExtensionFactory,
	Renderer,
} from "./extension.ts";

// infers flags, dependencies, providers, and commands through the chain
function _infersFlagsDependenciesProvidersAndCommandsThroughTheChain() {
	const logger = defineContext("logger").setup(() => ({ info: () => {} }));
	const provided = logger();
	const command = defineCommand("docs", (cmd) => cmd.action(() => "docs"));
	const logging = defineExtension("acme:help")
		.use(logger)
		.provide(provided)
		.add(command)
		.flags({ verbose: { type: "boolean" } })
		.postRun(async ({ ctx }) => {
			(await ctx.logger).info();
		});
	const _broad: PublicExtension<
		{ logger: { info: () => void } },
		readonly [typeof provided],
		{ readonly verbose: { readonly type: "boolean" } },
		readonly [typeof command]
	> = logging;
}

function _metadataRequirements() {
	const ID = "test:metadata";
	const needsVersion = defineExtension<"version">(ID)
		.preRun((ctx) => {
			type _version = Expect<Equal<typeof ctx.rootCommand.meta.version, string>>;
			type _description = Expect<
				Equal<typeof ctx.rootCommand.meta.description, string | undefined>
			>;
			type _command = Expect<Equal<typeof ctx.command.meta.version, string | undefined>>;
		})
		.postRun((ctx) => {
			const _value: string = ctx.rootCommand.meta.version;
		})
		.onError((_error, ctx) => {
			const _value: string = ctx.rootCommand.meta.version;
		})
		.build(({ snapshot }) => {
			const _value: string = snapshot.meta.version;
			return [];
		})
		.sections((snapshot) => {
			const _value: string = snapshot.meta.version;
			return [];
		});
	const plain = defineExtension(ID).preRun((ctx) => {
		type _version = Expect<Equal<typeof ctx.rootCommand.meta.version, string | undefined>>;
		const _snapshot: CommandSnapshot = ctx.rootCommand;
	});
	const needsUsage = defineExtension<"usage">(ID);
	// @ts-expect-error Requirements apply even without an invocation hook.
	new Crust("app").extend(needsUsage);
	new Crust("app", { usage: "app" }).extend(needsUsage);
	const sections = defineExtension<"sections">(ID).preRun((ctx) => {
		type _sections = Expect<
			Equal<typeof ctx.rootCommand.meta.sections, ReadonlyArray<CommandSection>>
		>;
	});
	new Crust("app", { sections: [] }).extend(sections);
	new Crust("app", {
		version: "1",
		usage: "app",
		sections: [{ title: "Examples", body: "app --help", only: [ID] }],
	}).extend(sections, needsVersion);
	// @ts-expect-error Fresh section literals reject unknown audience keys.
	new Crust("app", { sections: [{ title: "Examples", body: "app", onlyy: [] }] });
	const multi = defineExtension<"version" | "description">(ID).preRun((ctx) => {
		const _version: string = ctx.rootCommand.meta.version;
		const _description: string = ctx.rootCommand.meta.description;
		type _usage = Expect<Equal<typeof ctx.rootCommand.meta.usage, string | undefined>>;
	});
	new Crust("app").extend(plain);
	// @ts-expect-error Missing required root version.
	new Crust("app").extend(needsVersion);
	// @ts-expect-error A different metadata key cannot satisfy version.
	new Crust("app", { description: "app" }).extend(needsVersion);
	// @ts-expect-error Both metadata keys are required.
	new Crust("app", { version: "1" }).extend(multi);
	new Crust("app", { version: "1", description: "app" }).extend(multi);
	// @ts-expect-error Unknown root metadata keys are rejected alongside known keys.
	new Crust("app", { version: "1", descripton: "typo" });
	// @ts-expect-error Subcommand aliases are not root metadata, even alongside a version.
	new Crust("app", { version: "1", aliases: ["cli"] });
	const app = new Crust("app", { version: "1" });
	app.extend(needsVersion, plain);
	app.extend(plain, needsVersion);
	app.extend(plain).extend(needsVersion);
	app.flags({ verbose: { type: "boolean" } }).extend(needsVersion);
	app.args({ name: "file", type: "string" }).extend(needsVersion);
	app.action(() => 42).extend(needsVersion);
	const logger = defineContext("logger").setup(() => ({ info: () => {} }));
	app.provide(logger()).extend(needsVersion);
	const sub = defineCommand("sub", (cmd) => cmd.action(() => 42));
	app.add(sub).extend(needsVersion);
	app.command("child", (cmd) => cmd.action(() => 42)).extend(needsVersion);
	app
		.flags({ verbose: { type: "boolean" } })
		.args({ name: "file", type: "string" })
		.provide(logger())
		.add(sub)
		.command("child", (cmd) => cmd.action(() => 42))
		.action(() => 42)
		.extend(needsVersion);
	const _broad: AnyCrust = app;
	const unversioned = new Crust("app");
	const _broadPlain: AnyCrust = unversioned;
	// A missing key reports a readable brand instead of internal snapshot variance.
	type MissingVersion = Parameters<typeof unversioned.extend<[typeof plain, typeof needsVersion]>>;
	type _missingVersion = Expect<
		Equal<
			Extract<MissingVersion[1], { readonly FIX_ROOT_META: unknown }>["FIX_ROOT_META"],
			'Extension requires root metadata "version"; pass it to new Crust(name, { version })'
		>
	>;
	type _plainOk = Expect<Equal<Extract<keyof MissingVersion[0], "FIX_ROOT_META">, never>>;
	type MissingBoth = Extract<
		Parameters<typeof unversioned.extend<[typeof multi]>>[0],
		{ readonly FIX_ROOT_META: unknown }
	>["FIX_ROOT_META"];
	type _missingBoth = Expect<
		Equal<
			MissingBoth,
			| 'Extension requires root metadata "version"; pass it to new Crust(name, { version })'
			| 'Extension requires root metadata "description"; pass it to new Crust(name, { description })'
		>
	>;
	type MissingDescription = Extract<
		Parameters<typeof app.extend<[typeof multi]>>[0],
		{ readonly FIX_ROOT_META: unknown }
	>["FIX_ROOT_META"];
	type _missingDescription = Expect<
		Equal<
			MissingDescription,
			'Extension requires root metadata "description"; pass it to new Crust(name, { description })'
		>
	>;
	// @ts-expect-error Structural assignment must not manufacture metadata.
	const _laundered: typeof app = unversioned;
	const VersionedCrust = Crust<{}, [], {}, {}, {}, { demands: {} }, void, { version: string }>;
	// @ts-expect-error Explicit type arguments cannot manufacture metadata.
	new VersionedCrust("app");
	// @ts-expect-error Explicit undefined cannot manufacture metadata either.
	new VersionedCrust("app", undefined);
	const meta: RootCommandMeta = { version: "1" };
	// @ts-expect-error Widened metadata does not guarantee a version.
	new Crust("app", meta).extend(needsVersion);
	const specific = { version: "1" } satisfies RootCommandMeta;
	new Crust("app", specific).extend(needsVersion);
	const maybe = Math.random() ? "1" : undefined;
	// @ts-expect-error Possibly undefined fields do not satisfy a requirement.
	new Crust("app", { version: maybe }).extend(needsVersion);
	const union = Math.random() ? { version: "1" } : { description: "app" };
	// @ts-expect-error Every union member must satisfy the requirement.
	new Crust("app", union).extend(needsVersion);
	const optionalMeta = Math.random() ? { version: "1" } : undefined;
	const optionalApp = new Crust("app", optionalMeta);
	// @ts-expect-error An optional metadata argument cannot promise required fields.
	optionalApp.extend(needsVersion);
	const widenedOptionalMeta: RootCommandMeta | undefined = optionalMeta;
	const widenedOptionalApp = new Crust("app", widenedOptionalMeta);
	// @ts-expect-error Widened optional metadata cannot promise required fields either.
	widenedOptionalApp.extend(needsVersion);
	const conditional = Math.random() ? plain : needsVersion;
	// @ts-expect-error Conditional extensions retain their metadata requirements.
	unversioned.extend(conditional);
	app.extend(conditional);
	const tuple = [plain, needsVersion] as const;
	const list = [plain, needsVersion];
	// @ts-expect-error Tuple spread retains requirements.
	unversioned.extend(...tuple);
	// @ts-expect-error Array spread retains requirements.
	unversioned.extend(...list);
	app.extend(...tuple);
	app.extend(...list);
	// @ts-expect-error Ordinary Extension promises it accepts metadata-free contexts.
	const _widened: Extension = needsVersion;
	// @ts-expect-error Replacement does not undo the first registration's requirement.
	unversioned.extend(needsVersion, plain);
	// @ts-expect-error Structural copies retain the private metadata requirement.
	unversioned.extend({ ...needsVersion });
	// @ts-expect-error Later chain steps retain the metadata requirement.
	unversioned.extend(needsVersion.flags({ trace: { type: "boolean" } }));
	const versionedFactory = defineExtension<"version">(ID).factory((extension) => extension);
	// @ts-expect-error Factory products retain the metadata requirement.
	unversioned.extend(versionedFactory());
	app.extend(versionedFactory());
}

function _genericMetadataRequirements<K extends "version">(
	extension: Extension<{}, [], {}, [], K>,
) {
	const app = new Crust("app", { version: "1" });
	const unversioned = new Crust("app");
	const plain = defineExtension("test:generic-metadata").flags({
		verbose: {
			type: "boolean",
		},
	});
	app.extend(extension);
	const conditional = Math.random() ? plain : extension;
	const tuple = [plain, extension] as const;
	const list = [plain, extension];
	app.extend(conditional);
	app.extend(...tuple);
	app.extend(...list);
	// @ts-expect-error The generic requirement may include version.
	unversioned.extend(extension);
	// @ts-expect-error Generic unions retain their metadata requirements.
	unversioned.extend(conditional);
	// @ts-expect-error Generic tuple spreads retain their metadata requirements.
	unversioned.extend(...tuple);
	// @ts-expect-error Generic array spreads retain their metadata requirements.
	unversioned.extend(...list);
}

function _genericMultipleMetadataRequirements<K extends "version" | "description">(
	extension: Extension<{}, [], {}, [], K>,
) {
	new Crust("app", { version: "1", description: "app" }).extend(extension);
	// @ts-expect-error The root must guarantee every key the generic may require.
	new Crust("app", { version: "1" }).extend(extension);
}

function _fluentInference() {
	const ID = "test:inference";
	const logger = defineContext("logger").setup(() => ({ info: () => {} }));
	const instance = logger();
	const command = defineCommand("docs", (cmd) => cmd.action(() => "docs"));
	const logging = defineExtension<"version">(ID)
		.use(logger)
		.provide(instance)
		.add(command)
		.flags({ verbose: { type: "boolean", short: "v" } })
		.factory((extension, _label: string) =>
			extension.preRun(async ({ rootCommand, ctx, flags }) => {
				const _version: string = rootCommand.meta.version;
				type _flag = Expect<Equal<typeof flags.verbose, boolean | undefined>>;
				(await ctx.logger).info();
			}),
		);
	type _args = Expect<Equal<Parameters<typeof logging>, [_label: string]>>;
	// @ts-expect-error The factory keeps its argument types.
	logging(123);
	const docsLogging = logging("docs");
	const app = new Crust("app", { version: "1" }).extend(docsLogging);
	void run(app, ["docs"], { flags: { verbose: true } });
	app.action(async ({ ctx }) => {
		const _value: { info: () => void } = await ctx.logger;
	});
	const needsLogger = defineExtension<"version">(ID).use(logger);
	// @ts-expect-error Metadata requirements must not erase Context requirements.
	new Crust("app", { version: "1" }).extend(needsLogger);
	new Crust("app", { version: "1" }).provide(logger()).extend(needsLogger);
	const ordinary = defineExtension(ID).factory((extension, label: string) =>
		extension.flags({ label: { type: "string", default: label } }),
	);
	type _ordinaryArgs = Expect<Equal<Parameters<typeof ordinary>, [label: string]>>;
	const optional = defineExtension(ID).factory((extension, options: { a?: 1 } = {}) => {
		return extension;
	});
	type _optionalArgs = Expect<
		Equal<Parameters<typeof optional>, [options?: { a?: 1 } | undefined]>
	>;
	optional();
	const flags = { label: { type: "string" } } as const;
	const annotated: ExtensionFactory<[label: string], {}, [], typeof flags> = defineExtension(
		ID,
	).factory((extension, _label: string) => extension.flags(flags));
	annotated("value");
}

function _conditionalFactoryDependencies() {
	const ID = "test:conditional-factory";
	const db = defineContext("db").setup(() => "ok");
	const make = defineExtension<"version">(ID).factory((extension, enabled: boolean) =>
		enabled
			? extension.use(db).preRun(async ({ ctx, rootCommand }) => {
					(await ctx.db).toUpperCase();
					const _version: string = rootCommand.meta.version;
				})
			: extension,
	);
	type _args = Expect<Equal<Parameters<typeof make>, [enabled: boolean]>>;
	new Crust("app", { version: "1" }).provide(db()).extend(make(true));
	new Crust("app", { version: "1" }).provide(db()).extend(make(false));
	// @ts-expect-error Conditional factories retain every branch's Context requirements.
	new Crust("app", { version: "1" }).extend(make(true));
	// @ts-expect-error Conditional factories retain required root metadata.
	new Crust("app").provide(db()).extend(make(true));
	const wrongDb = defineContext("db").setup(() => 42);
	// @ts-expect-error A provider must satisfy every possible branch's value contract.
	new Crust("app", { version: "1" }).provide(wrongDb()).extend(make(true));
	new Crust("app", { version: "1" })
		.provide(db())
		.extend(make(true))
		// @ts-expect-error Conditional hook demands also constrain future descendants.
		.command("child", (command) => command.provide(wrongDb()));
}

function _positionalCallbacks() {
	const ID = "test:positions";
	const logger = defineContext("logger").setup(() => "logger");
	defineExtension(ID)
		.preRun(({ ctx, flags }) => {
			// @ts-expect-error Callbacks do not see Contexts declared after them.
			const _ctxLogger = ctx.logger;
			// @ts-expect-error Nor flags declared after them.
			const _flagsTrace = flags.trace;
		})
		.use(logger)
		.flags({ trace: { type: "boolean" }, verbose: { type: "count" } })
		.preRun(async ({ ctx, flags }) => {
			const _logger: string = await ctx.logger;
			type _trace = Expect<Equal<typeof flags.trace, boolean | undefined>>;
			type _verbose = Expect<Equal<typeof flags.verbose, number>>;
		})
		.renderer(({ flags }) => {
			// The selector also runs after a routing or argv syntax failure, so each flag may be absent.
			type _trace = Expect<Equal<typeof flags.trace, boolean | undefined>>;
			type _verbose = Expect<Equal<typeof flags.verbose, number | undefined>>;
			return undefined;
		})
		.onError((_error, { flags }) => {
			// After a routing or argv syntax failure `onError` has only the flags argv gave, so each may be absent.
			type _trace = Expect<Equal<typeof flags.trace, boolean | undefined>>;
			type _verbose = Expect<Equal<typeof flags.verbose, number | undefined>>;
		});
}

function _handleCallbacks() {
	const ID = "test:handle";
	const logger = defineContext("logger").setup(() => "logger");
	const owned = defineExtension(ID)
		.use(logger)
		.flags({ preview: { type: "boolean" }, mode: { type: "string" } });
	owned.handle(
		"preview",
		async ({ ctx, flags }) => {
			const _logger: string = await ctx.logger;
			type _preview = Expect<Equal<typeof flags.preview, boolean | undefined>>;
		},
		{ eager: true },
	);
	owned.handle("mode", () => {});
	// @ts-expect-error A handler binds only to a flag the Extension owns.
	owned.handle("help", () => {});
	// @ts-expect-error Flags declared later are not owned yet.
	defineExtension(ID).handle("preview", () => {});
	// @ts-expect-error A handler cannot return a value; it always ends the invocation.
	owned.handle("preview", () => "done");
	// @ts-expect-error preRun cannot end the invocation with a token.
	owned.preRun(() => ({ status: "handled" }));
	// What must wait for every check is returned as a function.
	owned.preRun(() => async () => {});
	// @ts-expect-error onError returns the function that prints the failure, not `true`.
	owned.onError(() => true);
	owned.onError((_error, ctx) => () => ctx.stderr("failed"));
	// @ts-expect-error defaults must be bound, not returned and silently ignored.
	owned.defaults(() => ({ flags: { mode: "fast" } }));
	// @ts-expect-error defaults supplies values by name.
	owned.defaults((ctx) => bindDefaults(ctx, ["fast"]));
	// @ts-expect-error A value is text, a number, or a boolean, as typed on the command line.
	owned.defaults((ctx) => bindDefaults(ctx, { flags: { mode: { fast: true } } }));
	owned.setup(({ defer, flags }) => {
		type _preview = Expect<Equal<typeof flags.preview, boolean | undefined>>;
		defer(() => {});
	});
	// @ts-expect-error Cleanup is registered with `defer`, not returned.
	owned.setup(() => () => {});
	// A `default` holding `undefined` is no default: hooks run before a missing flag is reported.
	defineExtension(ID)
		.flags({ quiet: { type: "boolean", required: true, default: undefined } })
		.setup(({ flags }) => {
			type _quiet = Expect<Equal<typeof flags.quiet, boolean | undefined>>;
		});
}

function _postRunOutcome() {
	defineExtension("test:outcome").postRun((_ctx, outcome) => {
		// @ts-expect-error The result exists only once the outcome is narrowed to completed.
		const _result = outcome.result;
	});
}

function _rendererSelector() {
	const logger = defineContext("logger").setup(() => "logger");
	const owned = defineExtension("test:renderer")
		.use(logger)
		.flags({ json: { type: "boolean" } });
	owned.renderer((ctx) => {
		type _json = Expect<Equal<typeof ctx.flags.json, boolean | undefined>>;
		type _logger = Expect<Equal<typeof ctx.ctx.logger, Promise<string>>>;
		// @ts-expect-error The selector runs after setups, so it cannot register cleanup.
		const _defer = ctx.defer;
		return ctx.flags.json === true
			? { text() {}, diag() {}, result(_value: unknown) {} }
			: undefined;
	});
	// @ts-expect-error A renderer handles both text and diagnostics.
	owned.renderer(() => ({ text() {} }));
	// Core awaits the selector, so it can lazy-load a formatter.
	owned.renderer(async () => ({ text() {}, diag() {} }));
	// @ts-expect-error A resolved renderer still handles both text and diagnostics.
	owned.renderer(async () => ({ text() {} }));
	const _renderer: Renderer = { text() {}, diag() {}, error(_error: unknown) {} };
}

function _parseCommandArgv() {
	defineExtension("test:parse").preRun(async (ctx) => {
		const db = defineCommand("db", (c) => c);
		// @ts-expect-error A path is a list of names, not a definition.
		await ctx.parseCommandArgv(db, []);
	});
}

// A command path always starts with the root's name.
function _commandPathsAreNonEmpty() {
	defineExtension("test:paths").preRun(async (ctx) => {
		const _root: string = ctx.commandPath[0];
		const parsed = await ctx.parseCommandArgv(["app"], []);
		const _parsed: string = parsed.path[0];
		const found = ctx.commandPathOf(defineCommand("db", (c) => c));
		if (found !== undefined) {
			const _found: string = found[0];
		}
		// @ts-expect-error An empty list is not a command path.
		const _empty: typeof ctx.commandPath = [];
	});
}

// Hook flags: the owned flags and those of the used Contexts, each possibly undefined; no others.
function _hookFlagsAreTheOwnedAndUsedContextFlags() {
	const settings = defineContext("settings")
		.flags({ level: { type: "string", choices: ["info", "warn"], default: "info" } })
		.setup(({ flags }) => flags.level);
	const plain = defineContext("plain").setup(() => "plain");
	const extension = defineExtension("test:hook-flags")
		.use(settings, plain)
		.flags({ trace: { type: "boolean", default: false } })
		.preRun(async ({ flags, ctx }) => {
			type _level = Expect<Equal<typeof flags.level, "info" | "warn" | undefined>>;
			type _trace = Expect<Equal<typeof flags.trace, boolean>>;
			// @ts-expect-error -- a typo is no flag
			const _levle = flags.levle;
			// A Context that owns flags rejects before validation, so pre-validation hooks lack it.
			// @ts-expect-error -- settings owns flags
			const _settings = ctx.settings;
			const _plain: string = await ctx.plain;
		})
		.handle("trace", (ctx) => {
			// @ts-expect-error -- handlers run before validation too
			const _ctxSettings = ctx.ctx.settings;
		});
	extension
		.defaults(async (context) => {
			const { flags, ctx } = context;
			type _level = Expect<Equal<typeof flags.level, "info" | "warn" | undefined>>;
			// @ts-expect-error -- defaults run before validation too
			const _ctxSettings2 = ctx.settings;
			const _plain: string = await ctx.plain;
			bindDefaults(context, {
				flags: { level: "warn", trace: true, tags: ["a", 1] },
				args: { name: undefined },
			});
		})
		.postRun(async ({ ctx }) => {
			const _level: "info" | "warn" = await ctx.settings;
		});
}

function _chainAfterGenericId<Id extends string>(id: Id) {
	new Crust("app")
		.extend(defineExtension(id).flags({ first: { type: "boolean" } }))
		.extend(defineExtension("second").flags({ second: { type: "string" } }))
		.flags({ third: { type: "number" } });
}

// A same-id registration that drops a flag removes it from every typed view.
function _replacingAnExtensionIdRecomputesItsFlags() {
	const id = "test:format";
	const old = defineExtension(id).flags({ format: { type: "string", default: "text" } });
	const replacement = defineExtension(id).flags({ color: { type: "boolean" } });
	new Crust("x")
		.extend(old)
		.extend(replacement)
		.action(({ flags }) => {
			// @ts-expect-error -- the replacement does not contribute format
			const _flagsFormat = flags.format;
			type _color = Expect<Equal<typeof flags.color, boolean | undefined>>;
		})
		.command("child", (c) =>
			c.action(({ flags }) => {
				// @ts-expect-error -- nor does it reach children
				const _flagsFormat2 = flags.format;
			}),
		);
	new Crust("x")
		.extend(old)
		.extend(old)
		.action(({ flags }) => {
			type _format = Expect<Equal<typeof flags.format, string>>;
		});
	// Another id keeps its flags.
	new Crust("x")
		.extend(old)
		.extend(defineExtension("test:other"))
		.action(({ flags }) => {
			type _format = Expect<Equal<typeof flags.format, string>>;
		});
	// A used Context's flags belong to its provider, which still provides them.
	const settings = defineContext("settings")
		.flags({ level: { type: "string", default: "info" } })
		.setup(({ flags }) => flags.level);
	const usesSettings = defineExtension(id)
		.use(settings)
		.postRun(async ({ ctx }) => {
			await ctx.settings;
		});
	new Crust("x")
		.provide(settings())
		.extend(usesSettings)
		.extend(defineExtension(id))
		.action(({ flags }) => {
			type _level = Expect<Equal<typeof flags.level, string>>;
		});
	// An Extension that adds commands keeps its id.
	const withCommand = defineExtension(id)
		.flags({ format: { type: "string", default: "text" } })
		.add(defineCommand("hello", (c) => c.action(() => {})));
	new Crust("x")
		.extend(withCommand)
		.extend(replacement)
		.action(({ flags }) => {
			// @ts-expect-error -- the replacement does not contribute format
			const _flagsFormat3 = flags.format;
		});
}

function _onlyACertainRegistrationRetiresAnId() {
	const condition = Math.random() > 0.5;
	const old = defineExtension("test:old").flags({
		q: { type: "string", required: true },
	});
	const same = defineExtension("test:old");
	const other = defineExtension("test:other");
	const maybe = defineExtension(condition ? "test:old" : "test:other");
	const rest: Array<typeof same> = [];
	// @ts-expect-error -- a union id may be the other one: q stays required
	void run(new Crust("x").extend(old).extend(maybe), []);
	const name: string = "old";
	const template = defineExtension(`test:${name}`);
	// @ts-expect-error -- a template id may be another one: q stays required
	void run(new Crust("x").extend(old).extend(template), []);
	void run(
		// @ts-expect-error -- a conditional list
		new Crust("x").extend(old).extend(...(condition ? ([same] as const) : ([other] as const))),
		[],
	);
	void run(
		// @ts-expect-error -- a list that may be empty
		new Crust("x").extend(old).extend(...(condition ? ([same] as const) : ([] as const))),
		[],
	);
	// @ts-expect-error -- a conditional element
	void run(new Crust("x").extend(old).extend(condition ? same : other), []);
	// @ts-expect-error -- an open list
	void run(new Crust("x").extend(old).extend(...rest), []);
	// A certain replacement, alone or beside another Extension, retires q.
	void run(new Crust("x").extend(old).extend(same), []);
	void run(new Crust("x").extend(old).extend(other, same), []);
	// @ts-expect-error -- another id keeps q required
	void run(new Crust("x").extend(old).extend(other), []);
}

// An erased Extension factory cannot be called: its arguments may be required.
function _erasedExtensionFactoryIsNotCallable() {
	const configured = defineExtension("needs-args").factory((extension, _url: string) => extension);
	const erased: AnyExtensionFactory = configured;
	// @ts-expect-error -- not even with no arguments
	erased();
	configured("https://example.com");
}

// A factory whose callback returns its handle through an erasing helper still returns an Extension.
function _erasedFactoryResult(
	erase: (source: UseSource) => Exclude<UseSource, AnyExtensionFactory | AnyContextFactory>,
) {
	const made = defineExtension("erased").factory((extension) => erase(extension));
	type _callable = Expect<Equal<ReturnType<typeof made>, AnyExtension>>;
	made();
}
