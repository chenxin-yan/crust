import { defineContext } from "../../src/api/context.ts";
import type { AnyContextFactory } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import type {
	AnyExtension,
	UseSource,
	AnyExtensionFactory,
	Extension,
	ExtensionFactory,
	Renderer,
} from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCrust, RootCommandMeta } from "../../src/command/crust.ts";
import { bindDefaults } from "../../src/command/input-binding.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { CommandSnapshot } from "../../src/command/snapshot.ts";
// The public entry's export, so that dropping it there fails the first check below.
import type { Extension as PublicExtension } from "../../src/index.ts";
import type { CommandSection, NoKeys } from "../../src/types.ts";
import type { Equal, Expect } from "../support/helpers.ts";

// infers flags, dependencies, providers, and commands through the chain
function _infersFlagsDependenciesProvidersAndCommandsThroughTheChain() {
	const logger = defineContext("logger").setup(() => ({ info: () => {} }));
	const provided = logger();
	const command = defineCommand("docs").action(() => "docs");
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
		{ local: { readonly verbose: { readonly type: "boolean" } } },
		readonly [typeof command]
	> = logging;
}

function _subtreeScope() {
	type Policy = Extension<NoKeys, [], NoKeys, [], never, NoKeys, NoKeys, "policy", "subtree">;
	const _default: Policy = defineExtension("policy");
	const _explicit: Policy = defineExtension("policy", { scope: "subtree" });
	const _factory: ExtensionFactory<
		[],
		NoKeys,
		[],
		NoKeys,
		[],
		never,
		NoKeys,
		NoKeys,
		"policy",
		"subtree"
	> = defineExtension("policy").factory((e) => e);
}

function _metadataRequirements() {
	const ID = "test:metadata";
	const needsVersion = defineExtension<"version", typeof ID>(ID, { scope: "root" })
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
		.build(({ snapshot, stderr }) => {
			stderr(snapshot.meta.version);
			// @ts-expect-error -- build notes are messages, not a byte stream
			stderr.write("partial");
			const _value: string = snapshot.meta.version;
			return [];
		})
		.sections((snapshot) => {
			const _value: string = snapshot.meta.version;
			return [];
		});
	const plain = defineExtension("test:plain").preRun((ctx) => {
		type _version = Expect<Equal<typeof ctx.rootCommand.meta.version, string | undefined>>;
		const _snapshot: CommandSnapshot = ctx.rootCommand;
	});
	const needsUsage = defineExtension<"usage">(ID, { scope: "root" });
	// @ts-expect-error Requirements apply even without an invocation hook.
	defineCommand("app").extend(needsUsage);
	defineCommand("app", { usage: "app" }).extend(needsUsage);
	const sections = defineExtension<"sections">("test:sections", { scope: "root" }).preRun((ctx) => {
		type _sections = Expect<
			Equal<typeof ctx.rootCommand.meta.sections, ReadonlyArray<CommandSection>>
		>;
	});
	defineCommand("app", { sections: [] }).extend(sections);
	defineCommand("app", {
		version: "1",
		usage: "app",
		sections: [{ title: "Examples", body: "app --help", only: [ID] }],
	}).extend(sections, needsVersion);
	// @ts-expect-error Fresh section literals reject unknown audience keys.
	defineCommand("app", { sections: [{ title: "Examples", body: "app", onlyy: [] }] });
	const multi = defineExtension<"version" | "description">(ID, { scope: "root" }).preRun((ctx) => {
		const _version: string = ctx.rootCommand.meta.version;
		const _description: string = ctx.rootCommand.meta.description;
		type _usage = Expect<Equal<typeof ctx.rootCommand.meta.usage, string | undefined>>;
	});
	defineCommand("app").extend(plain);
	// @ts-expect-error Missing required root version.
	defineCommand("app").extend(needsVersion);
	// @ts-expect-error A different metadata key cannot satisfy version.
	defineCommand("app", { description: "app" }).extend(needsVersion);
	// @ts-expect-error Both metadata keys are required.
	defineCommand("app", { version: "1" }).extend(multi);
	defineCommand("app", { version: "1", description: "app" }).extend(multi);
	// @ts-expect-error Unknown root metadata keys are rejected alongside known keys.
	defineCommand("app", { version: "1", descripton: "typo" });
	// The same definition can be an entry point or a child.
	defineCommand("app", { version: "1", aliases: ["cli"] });
	const app = defineCommand("app", { version: "1" });
	// @ts-expect-error -- requiring metadata must not hide a duplicate id
	app.extend(needsVersion, defineExtension(ID));
	const db = defineContext("db").setup(() => 42);
	const policy = defineExtension("policy").provide(db());
	const child = defineCommand("billing").provide(db()).use(policy);
	const host = app.extend(needsVersion).add(child);
	// @ts-expect-error -- providing db and installing needsVersion do not install policy
	void run(host, ["billing"]);
	void run(host.extend(policy), ["billing"]);
	app.extend(needsVersion, plain);
	app.extend(plain, needsVersion);
	app.extend(plain).extend(needsVersion);
	app.flags({ verbose: { type: "boolean" } }).extend(needsVersion);
	app.args({ name: "file", type: "string" }).extend(needsVersion);
	app.action(() => 42).extend(needsVersion);
	const logger = defineContext("logger").setup(() => ({ info: () => {} }));
	app.provide(logger()).extend(needsVersion);
	const sub = defineCommand("sub").action(() => 42);
	app.add(sub).extend(needsVersion);
	app.add(defineCommand("child").action(() => 42)).extend(needsVersion);
	app
		.flags({ verbose: { type: "boolean" } })
		.args({ name: "file", type: "string" })
		.provide(logger())
		.add(sub)
		.add(defineCommand("child").action(() => 42))
		.action(() => 42)
		.extend(needsVersion);
	const _broad: AnyCrust = app;
	const unversioned = defineCommand("app");
	const _broadPlain: AnyCrust = unversioned;
	// A missing key reports a readable brand instead of internal snapshot variance.
	type MissingVersion = Parameters<typeof unversioned.extend<[typeof plain, typeof needsVersion]>>;
	type _missingVersion = Expect<
		Equal<
			Extract<MissingVersion[1], { readonly FIX_ROOT_META: unknown }>["FIX_ROOT_META"],
			'Extension requires root metadata "version"; pass it to defineCommand(name, { version })'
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
			| 'Extension requires root metadata "version"; pass it to defineCommand(name, { version })'
			| 'Extension requires root metadata "description"; pass it to defineCommand(name, { description })'
		>
	>;
	type MissingDescription = Extract<
		Parameters<typeof app.extend<[typeof multi]>>[0],
		{ readonly FIX_ROOT_META: unknown }
	>["FIX_ROOT_META"];
	type _missingDescription = Expect<
		Equal<
			MissingDescription,
			'Extension requires root metadata "description"; pass it to defineCommand(name, { description })'
		>
	>;
	// @ts-expect-error Structural assignment must not manufacture metadata.
	const _laundered: typeof app = unversioned;
	const versioned = defineCommand<"app", { version: string }>;
	// @ts-expect-error Explicit type arguments cannot manufacture metadata.
	versioned("app").extend(needsVersion);
	// @ts-expect-error Explicit undefined cannot manufacture metadata either.
	versioned("app", undefined).extend(needsVersion);
	const meta: RootCommandMeta = { version: "1" };
	// @ts-expect-error Widened metadata does not guarantee a version.
	defineCommand("app", meta).extend(needsVersion);
	const specific = { version: "1" } satisfies RootCommandMeta;
	defineCommand("app", specific).extend(needsVersion);
	const maybe = Math.random() ? "1" : undefined;
	// @ts-expect-error Possibly undefined fields do not satisfy a requirement.
	defineCommand("app", { version: maybe }).extend(needsVersion);
	const union = Math.random() ? { version: "1" } : { description: "app" };
	// @ts-expect-error Every union member must satisfy the requirement.
	defineCommand("app", union).extend(needsVersion);
	const optionalMeta = Math.random() ? { version: "1" } : undefined;
	const optionalApp = defineCommand("app", optionalMeta);
	// @ts-expect-error An optional metadata argument cannot promise required fields.
	optionalApp.extend(needsVersion);
	const widenedOptionalMeta: RootCommandMeta | undefined = optionalMeta;
	const widenedOptionalApp = defineCommand("app", widenedOptionalMeta);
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
	// @ts-expect-error Each Extension must have its required metadata.
	unversioned.extend(needsVersion, plain);
	// @ts-expect-error Structural copies retain the private metadata requirement.
	unversioned.extend({ ...needsVersion });
	// @ts-expect-error Later chain steps retain the metadata requirement.
	unversioned.extend(needsVersion.flags({ trace: { type: "boolean" } }));
	const versionedFactory = defineExtension<"version">(ID, { scope: "root" }).factory(
		(extension) => extension,
	);
	// @ts-expect-error Factory products retain the metadata requirement.
	unversioned.extend(versionedFactory());
	app.extend(versionedFactory());
}

function _genericMetadataRequirements<K extends "version">(
	extension: Extension<{}, [], {}, [], K>,
) {
	const app = defineCommand("app", { version: "1" });
	const unversioned = defineCommand("app");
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
	defineCommand("app", { version: "1", description: "app" }).extend(extension);
	// @ts-expect-error The root must guarantee every key the generic may require.
	defineCommand("app", { version: "1" }).extend(extension);
}

function _fluentInference() {
	const ID = "test:inference";
	const logger = defineContext("logger").setup(() => ({ info: () => {} }));
	const instance = logger();
	const command = defineCommand("docs").action(() => "docs");
	const logging = defineExtension<"version">(ID, { scope: "root" })
		.use(logger)
		.provide(instance)
		.add(command)
		.globalFlags({ verbose: { type: "boolean", short: "v" } })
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
	const app = defineCommand("app", { version: "1" }).extend(docsLogging);
	void run(app, ["docs"], { flags: { verbose: true } });
	app.use(docsLogging).action(async ({ ctx }) => {
		const _value: { info: () => void } = await ctx.logger;
	});
	const needsLogger = defineExtension<"version">(ID, { scope: "root" }).use(logger);
	// @ts-expect-error Metadata requirements must not erase Context requirements.
	void run(defineCommand("app", { version: "1" }).extend(needsLogger), []);
	void run(defineCommand("app", { version: "1" }).provide(logger()).extend(needsLogger), []);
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
	const annotated: ExtensionFactory<[label: string], {}, [], { local: typeof flags }> =
		defineExtension(ID).factory((extension, _label: string) => extension.flags(flags));
	annotated("value");
}

function _conditionalFactoryDependencies() {
	const ID = "test:conditional-factory";
	const db = defineContext("db").setup(() => "ok");
	const make = defineExtension<"version">(ID, { scope: "root" }).factory(
		(extension, enabled: boolean) =>
			enabled
				? extension.use(db).preRun(async ({ ctx, rootCommand }) => {
						(await ctx.db).toUpperCase();
						const _version: string = rootCommand.meta.version;
					})
				: extension,
	);
	type _args = Expect<Equal<Parameters<typeof make>, [enabled: boolean]>>;
	defineCommand("app", { version: "1" }).provide(db()).extend(make(true));
	defineCommand("app", { version: "1" }).provide(db()).extend(make(false));
	// @ts-expect-error Conditional factories retain every branch's Context requirements.
	void run(defineCommand("app", { version: "1" }).extend(make(true)), []);
	// @ts-expect-error Conditional factories retain required root metadata.
	defineCommand("app").provide(db()).extend(make(true));
	const wrongDb = defineContext("db").setup(() => 42);
	// @ts-expect-error A provider must satisfy every possible branch's value contract.
	defineCommand("app", { version: "1" }).provide(wrongDb()).extend(make(true));
	defineCommand("app", { version: "1" })
		.provide(db())
		.extend(make(true))
		// @ts-expect-error -- a descendant must satisfy every possible hook demand
		.add(defineCommand("child").provide(wrongDb()));
}

function _positionalCallbacks() {
	const ID = "test:positions";
	const logger = defineContext("logger").setup(() => "logger");
	defineExtension(ID, { scope: "root" })
		.preRun(({ ctx, flags }) => {
			// @ts-expect-error Callbacks do not see Contexts declared after them.
			const _ctxLogger = ctx.logger;
			// @ts-expect-error Nor flags declared after them.
			const _flagsTrace = flags.trace;
		})
		.use(logger)
		.globalFlags({ trace: { type: "boolean" }, verbose: { type: "count" } })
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
		.onResult(async (result, context) => {
			type _result = Expect<Equal<typeof result, unknown>>;
			type _verbose = Expect<Equal<typeof context.flags.verbose, number>>;
			const name: string = await context.ctx.logger;
			// @ts-expect-error Only the selected printer receives output streams.
			context.stdout("early");
			// @ts-expect-error Status belongs in the returned decision, not a setter.
			context.exitCode(1);
			return {
				exitCode: 1,
				print: ({ stderr }) => stderr(name),
			};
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
	const seen: Array<unknown> = [];
	const observe: (result: unknown) => void = (result) => seen.push(result);
	// @ts-expect-error A void callback can return a hidden value and swallow later handlers.
	owned.onResult(observe);
	// @ts-expect-error A valid printer must not hide a misspelled exitCode.
	owned.onResult(() => ({ exitcode: 1, print: ({ stderr }) => stderr("failed") }));
	const typo = { exitCode: 1, prnit: () => "failed" };
	// @ts-expect-error Check the keys of each branch after awaiting, even for stored decisions.
	owned.onResult(async (value) => (value ? typo : { exitCode: 0 }));
	owned.onResult((value) => {
		if (typeof value !== "string") {
			return undefined;
		}
		return { print: ({ stdout }) => stdout(value) };
	});
	// @ts-expect-error Decline with undefined; an empty decision would swallow later handlers.
	owned.onResult(() => ({}));
	// @ts-expect-error Return a decision, not eager output.
	owned.onResult(() => "done");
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
	const owned = defineExtension("test:renderer", { scope: "root" })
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
		const db = defineCommand("db");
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
		const found = ctx.commandPathOf(defineCommand("db"));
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
		.globalFlags({ trace: { type: "boolean", default: false } })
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
	defineCommand("app").extend(defineExtension("first"), defineExtension(id));
	defineCommand("app")
		.extend(defineExtension(id).flags({ first: { type: "boolean" } }))
		.extend(defineExtension("second").flags({ second: { type: "string" } }))
		.flags({ third: { type: "number" } });
}

function _uniqueExtensionIds(condition: boolean, name: string) {
	const format = defineExtension("out").flags({ fmt: { type: "string", default: "text" } });
	const same = defineExtension("out");
	const other = defineExtension("other");
	const app = defineCommand("x")
		.extend(format)
		.action(({ flags }) => flags.fmt.toUpperCase());
	// @ts-expect-error -- registering another "out" cannot take fmt away from the action
	app.extend(same);
	// @ts-expect-error -- even the same handle cannot be registered twice
	defineCommand("x").extend(format, format);
	const commands = same.add(defineCommand("hello").action(() => 1));
	// @ts-expect-error -- an id must also be unique in a batch with commands
	defineCommand("x").extend(format, other, commands);
	// @ts-expect-error -- a previous batch retains every id
	defineCommand("x").extend(other, commands).extend(format);

	const dynamic: Array<Extension> = [];
	// @ts-expect-error -- a spread cannot hide a required duplicate after it
	defineCommand("x").extend(format, ...dynamic, same);
	defineCommand("x")
		.extend(...dynamic, same)
		// @ts-expect-error -- a previous batch retains its required suffix
		.extend(format);
	// @ts-expect-error -- both choices are already registered
	app.extend(other).extend(condition ? same : other);
	// @ts-expect-error -- both choices occur later in the same batch
	defineCommand("x").extend(condition ? same : other, same, other);
	// @ts-expect-error -- both choices occur earlier in the same batch
	defineCommand("x").extend(same, other, condition ? same : other);
	defineCommand("x").extend(condition ? same : other, same);
	// @ts-expect-error -- an unrelated choice cannot hide a fully covered union across a spread
	app.extend(condition ? same : other, ...dynamic, other, defineExtension(condition ? "x" : "y"));
	// @ts-expect-error -- the required suffix and previous calls cover both choices
	app.extend(...dynamic, other, defineExtension(condition ? "out" : "other"));

	const maybe = condition ? ([same] as const) : ([] as const);
	// @ts-expect-error -- a conditional prefix cannot hide two required copies
	defineCommand("x").extend(...maybe, other, other);
	defineCommand("x")
		.extend(...maybe, other)
		// @ts-expect-error -- other is registered on both branches
		.extend(other);
	// @ts-expect-error -- both branches fail, but for different ids
	defineCommand("x").extend(...(condition ? ([same, same] as const) : ([other, other] as const)));
	defineCommand("x")
		.extend(...maybe, other)
		.extend(same);
	defineCommand("x").extend(...maybe, same);

	const rest: Array<typeof same> = [];
	// @ts-expect-error -- a widened id cannot hide an earlier literal
	app.extend(defineExtension(name)).extend(same);
	app.extend(defineExtension(`out${name}`));
	app.extend(defineExtension(condition ? "out" : "other"));
	const required = same.flags({ q: { type: "string", required: true } });
	const conditional = defineCommand("x")
		.extend(required)
		.extend(condition ? same : other);
	// @ts-expect-error -- a conditional Extension leaves q required
	void run(conditional, []);
	void run(conditional, [], { flags: { q: "value" } });
	const options = condition ? ([same] as const) : ([other] as const);
	const extended = app.extend(...options);
	// @ts-expect-error -- only the branch that registered other can reach this call
	extended.extend(other);
	extended.extend(defineExtension("fresh"));
	app.extend(...rest);
	defineCommand("x")
		.extend(condition ? same : other)
		.extend(format);
	defineCommand("x")
		.extend(...options)
		.extend(format);
	defineCommand("x")
		.extend(...rest)
		.extend(format);
	defineCommand("x")
		.extend(format, defineExtension(name))
		.extend(other)
		.action(({ flags }) => {
			type _format = Expect<Equal<typeof flags.fmt, string>>;
		});
}

function _copiedFactoryProduct() {
	const original = defineExtension("original");
	const other = defineExtension("other");
	const make = original.factory((extension) => ({ ...extension, id: "other" }) as const);
	const _identity: "original" = make.id;
	const _visible: "other" = make().id;
	defineCommand("x").extend(make(), other);
	// @ts-expect-error -- a factory product keeps the same sealed id
	defineCommand("x").extend(make(), original);
}

// An erased Extension factory cannot be called: its arguments may be required.
function _erasedExtensionFactoryIsNotCallable() {
	const configured = defineExtension("needs-args").factory((extension, _url: string) => extension);
	const erased: AnyExtensionFactory = configured;
	// @ts-expect-error -- not even with no arguments
	erased();
	configured("https://example.com");
}

// Erasing contributions is fine if the helper preserves scope.
function _erasedFactoryResult(
	erase: (source: UseSource) => Exclude<UseSource, AnyExtensionFactory | AnyContextFactory>,
	eraseContributions: (source: UseSource) => AnyExtension<keyof RootCommandMeta, "subtree">,
) {
	// @ts-expect-error -- the helper erased the scope as well
	defineExtension("erased").factory((extension) => erase(extension));
	const made = defineExtension("erased").factory((extension) => eraseContributions(extension));
	type _callable = Expect<Equal<ReturnType<typeof made>, ReturnType<typeof eraseContributions>>>;
	made();
}
