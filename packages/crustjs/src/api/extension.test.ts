import { describe, expect, it } from "vite-plus/test";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { extraKeys, lineSink, unwrap } from "../../tests/helpers.ts";
import { run } from "../command/run-invocation.ts";
import {
	snapshot as snapshotApp,
	Crust,
	CrustError,
	defineCommand,
	defineContext,
	defineExtension,
} from "../index.ts";
import type { AnyCrust } from "../index.ts";

describe("defineExtension", () => {
	const HELP = "acme:help";
	const help = defineExtension(HELP).factory(
		(extension, options: { readonly verbose?: boolean } = {}) =>
			extension.flags({ verbose: { type: "boolean", default: options.verbose ?? false } }),
	);

	it("exposes the identity and builds frozen, normalized Extensions with default options", async () => {
		expect(help.id).toBe(HELP);
		const extension = help();
		expect(extension.id).toBe(HELP);
		expect(Object.isFrozen(extension)).toBe(true);
		const snapshot = await snapshotApp(new Crust("app").extend(extension));
		expect(snapshot.flags.verbose?.default).toBe(false);
		const verbose = await snapshotApp(new Crust("app").extend(help({ verbose: true })));
		expect(verbose.flags.verbose?.default).toBe(true);
		type _args = Expect<
			Equal<Parameters<typeof help>, [options?: { readonly verbose?: boolean } | undefined]>
		>;
	});

	it("rejects blank and untrimmed dynamic ids", () => {
		for (const id of ["", " ", " acme:docs", "acme:docs\n"] as Array<string>) {
			expect(() => defineExtension(id), JSON.stringify(id)).toThrow(
				expect.objectContaining({
					code: "DEFINITION",
					details: { subject: "extension", reason: "empty-id" },
				}),
			);
		}
	});

	it("accepts the factory and the handle as section consumers", async () => {
		const handle = defineExtension(HELP);
		const app = new Crust("help", {
			sections: [
				{ title: "Examples", body: "help --verbose", only: [help] },
				{ title: "Notes", body: "help", except: [handle] },
			],
		});
		const sections = (await snapshotApp(app)).meta.sections;
		expect(sections?.[0]?.only).toEqual([HELP]);
		expect(sections?.[1]?.except).toEqual([HELP]);
	});

	it("keeps every step immutable and leaves earlier handles untouched", async () => {
		const logger = defineContext("logger").setup(() => "logger");
		const empty = defineExtension(HELP);
		const used = empty.use(logger);
		const flagged = used.flags({ trace: { type: "boolean" } });
		expect(used).not.toBe(empty);
		expect(flagged).not.toBe(used);
		for (const handle of [empty, used, flagged]) {
			expect(Object.isFrozen(handle)).toBe(true);
		}
		expect((await snapshotApp(new Crust("app").extend(empty))).flags).toEqual({});
		// @ts-expect-error -- `used` demands logger, which nothing provides
		await expect(snapshotApp(new Crust("app").extend(used))).rejects.toThrow(
			'No provider for Context "logger"',
		);
		const provided = new Crust("app").provide(logger());
		expect((await snapshotApp(provided.extend(used))).flags).toEqual({});
		expect(Object.keys((await snapshotApp(provided.extend(flagged))).flags)).toEqual(["trace"]);
	});

	it("appends repeated collection calls in order", async () => {
		const a = defineContext("a").setup(() => "a");
		const b = defineContext("b").setup(() => "b");
		const first = defineCommand("first", (cmd) => cmd);
		const second = defineCommand("second", (cmd) => cmd);
		const seen: Array<Array<string>> = [];
		const extension = defineExtension(HELP)
			.use(a)
			.use(b)
			.provide(a())
			.provide(b())
			.flags({ one: { type: "boolean" } })
			.flags({ two: { type: "string" } })
			.add(first)
			.add(second)
			.preRun(({ ctx }) => void seen.push(Object.keys(ctx)));
		const app = new Crust("app").extend(extension).action(() => {});
		const snapshot = await snapshotApp(app);
		expect(Object.keys(snapshot.flags)).toEqual(["one", "two"]);
		expect(Object.keys(snapshot.subCommands)).toEqual(["first", "second"]);
		await unwrap(run(app, []));
		expect(seen).toEqual([["a", "b"]]);
	});

	it("replaces repeated lifecycle setters", async () => {
		const seen: Array<string> = [];
		const extension = defineExtension(HELP)
			.preRun(() => void seen.push("first pre"))
			.postRun(() => void seen.push("first post"))
			.preRun(() => void seen.push("second pre"))
			.postRun(() => void seen.push("second post"));
		await unwrap(
			run(
				new Crust("app").extend(extension).action(() => {}),
				[],
			),
		);
		expect(seen).toEqual(["second pre", "second post"]);
	});

	it("runs noAction after validation in place of a missing action, skipping preRun, unless a handler fires", async () => {
		const seen: Array<string> = [];
		const first = defineExtension("first")
			.setup(() => void seen.push("first setup"))
			.preRun(() => void seen.push("first pre"));
		const second = defineExtension("second")
			.preRun(() => void seen.push("second pre"))
			.noAction(() => void seen.push("second noAction"));
		const app = new Crust("app")
			.extend(first, second)
			.args({ name: "name", type: "string", required: true })
			.command("leaf", (command) => command.action(() => void seen.push("action")));
		// The types offer no root path to an app whose root has no action; the erased app takes any.
		const erased: AnyCrust = app;

		expect(await run(erased, [], {})).toMatchObject({
			status: "failed",
			error: { code: "VALIDATION", message: 'Missing required argument "<name>"' },
		});
		expect(seen).toEqual(["first setup"]);

		seen.length = 0;
		expect(await run(erased, [], { args: { name: "x" } })).toMatchObject({
			status: "handled",
			by: "second",
		});
		expect(seen).toEqual(["first setup", "second noAction"]);

		seen.length = 0;
		await unwrap(run(app, ["leaf"]));
		expect(seen).toEqual(["first setup", "first pre", "second pre", "action"]);

		seen.length = 0;
		const claimed: AnyCrust = new Crust("app")
			.extend(
				second,
				defineExtension("claim")
					.flags({ stop: { type: "boolean" } })
					.handle("stop", () => {}),
			)
			.command("leaf", (command) => command.action(() => {}));
		expect(await run(claimed, [], { flags: { stop: true } })).toMatchObject({
			status: "handled",
			by: "claim",
		});
		expect(seen).toEqual([]);

		const unclaimed: AnyCrust = new Crust("app")
			.extend(first)
			.command("leaf", (c) => c.action(() => {}));
		// Without noAction, a group run bare names its commands.
		expect(await run(unclaimed, [])).toMatchObject({
			status: "failed",
			error: { code: "VALIDATION", message: "Missing command. Available: leaf" },
			exitCode: 2,
		});
	});

	it("validates flags at the offending call", () => {
		const factory = defineExtension(HELP).factory((extension, short: string) =>
			extension.flags({ verbose: { type: "boolean", short } }),
		);
		expect(factory("v").id).toBe(HELP);
		expect(() => factory("long")).toThrow("one character");
	});

	it("owns flag inputs before deriving handles or invoking factories", async () => {
		const aliases = ["p"];
		const flag = { type: "number" as const, default: 1, aliases };
		const original = defineExtension(HELP).flags({ port: flag });
		flag.default = 2;
		aliases.push("invalid");
		const derived = original.preRun(() => {});
		const factory = original.factory((extension) => extension.postRun(() => {}));
		for (const extension of [original, derived, factory()]) {
			const snapshot = await snapshotApp(new Crust("app").extend(extension));
			expect(snapshot.flags.port?.default).toBe(1);
			expect(snapshot.flags.port?.aliases).toEqual(["p"]);
		}
	});

	it("rejects spelling collisions across local and global flags", () => {
		expect(() =>
			defineExtension(HELP)
				.globalFlags({ verbose: { type: "boolean", short: "v" } })
				.flags({ version: { type: "boolean", short: "v" } }),
		).toThrow("collides");
	});

	it("checks flag collisions against provided Context flags across calls", () => {
		const owner = defineContext("owner")
			.flags({ token: { type: "string" } })
			.setup(() => 1);
		expect(() =>
			defineExtension(HELP)
				.provide(owner())
				.flags({ token: { type: "boolean" } }),
		).toThrow(CrustError);
		expect(() =>
			defineExtension(HELP)
				.flags({ token: { type: "boolean" } })
				.provide(owner()),
		).toThrow(CrustError);
		expect(() =>
			defineExtension(HELP)
				.flags({ token: { type: "boolean" } })
				.flags({ token: { type: "string" } }),
		).toThrow(CrustError);
	});

	it.each(["toJSON", "inputSchema", "extension", "inherited"])("refuses to own `%s`", (key) => {
		expect(() => defineExtension(HELP).owns(...extraKeys(key))).toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				details: { subject: "extension", name: HELP, reason: "reserved-name" },
			}),
		);
	});

	it("rejects factories that return a differently identified Extension", () => {
		const other = defineExtension("acme:other");
		const rebranded = defineExtension(HELP).factory(() => other);
		expect(rebranded.id).toBe(HELP);
		expect(() => rebranded()).toThrow(CrustError);
		const spoofed = defineExtension(HELP).factory(() => ({ ...other, id: HELP }));
		expect(() => spoofed()).toThrow(CrustError);
		const same = defineExtension(HELP).factory(() => defineExtension(HELP));
		expect(same().id).toBe(HELP);
	});

	it("infers flags, dependencies, providers, and commands through the chain", async () => {
		const logger = defineContext("logger").setup(() => ({ info: () => {} }));
		const provided = logger();
		const command = defineCommand("docs", (cmd) => cmd.action(() => "docs"));
		const seen: Array<string> = [];
		const logging = defineExtension(HELP)
			.use(logger)
			.provide(provided)
			.add(command)
			.flags({ verbose: { type: "boolean" } })
			.postRun(async ({ ctx, flags }) => {
				(await ctx.logger).info();
				seen.push("post");
				type _flag = Expect<Equal<typeof flags.verbose, boolean | undefined>>;
			});
		await unwrap(run(new Crust("app").extend(logging), ["docs"]));
		expect(seen).toEqual(["post"]);
	});

	it("specializes metadata without changing factory identity or runtime normalization", async () => {
		const emit = defineExtension<"version" | "sections">(HELP).factory(
			(extension, prefix: string) =>
				extension.flags({ prefix: { type: "string", default: prefix } }).preRun((ctx) => {
					ctx.stdout(`${ctx.flags.prefix}:${ctx.rootCommand.meta.version}`);
					expect(ctx.rootCommand.meta.sections[0]?.only).toEqual([HELP]);
				}),
		);
		const output: Array<string> = [];
		const instance = emit("release");
		expect(emit.id).toBe(HELP);
		expect(instance.id).toBe(HELP);
		expect(Object.isFrozen(instance)).toBe(true);
		await unwrap(
			run(
				new Crust("app", {
					version: "1.2.3",
					sections: [{ title: "Example", body: "app", only: [emit] }],
				})
					.extend(instance)
					.action(() => {}),
				[],
				{},
				{ stdout: lineSink(output).write },
			),
		);
		expect(output).toEqual(["release:1.2.3"]);
	});
});

describe("Extension Context declarations", () => {
	const ID = "acme:contexts";

	it("uses declare consumption only; hooks read Contexts the application provides", async () => {
		const logger = defineContext("logger").setup(() => "app logger");
		const seen: Array<string> = [];
		const consumer = defineExtension(ID)
			.use(logger)
			.preRun(async ({ ctx }) => void seen.push(await ctx.logger));
		await unwrap(
			run(
				new Crust("app")
					.provide(logger())
					.extend(consumer)
					.action(() => {}),
				[],
			),
		);
		expect(seen).toEqual(["app logger"]);
		// @ts-expect-error A consumed Context still needs an application provider.
		const missing = new Crust("app").extend(consumer);
		await expect(snapshotApp(missing)).rejects.toThrow('No provider for Context "logger"');
	});

	it("a hook's ctx enumerates only the Contexts its Extension names, not what those use", async () => {
		const config = defineContext("config").setup(() => "a string");
		const db = defineContext("db")
			.use(config)
			.setup(async ({ ctx }) => (await ctx.config).length);
		let keys: Array<string> = [];
		let value = 0;
		const reader = defineExtension(ID)
			.use(db)
			.preRun(async ({ ctx }) => {
				keys = Object.keys(ctx);
				value = await ctx.db;
			});
		await unwrap(
			run(
				new Crust("app")
					.provide(config(), db())
					.extend(reader)
					.action(() => {}),
				[],
			),
		);
		// `config` is what `db` uses: the hook's type does not name it, so its bag does not hold it.
		expect(keys).toEqual(["db"]);
		expect(value).toBe(8);
	});

	it("provided Contexts are not exposed to the Extension's own hooks without use", async () => {
		const metrics = defineContext("metrics").setup(() => "metrics");
		let keys: Array<string> = [];
		const provider = defineExtension(ID)
			.provide(metrics())
			.preRun(({ ctx }) => {
				keys = Object.keys(ctx);
				// @ts-expect-error Provided Contexts are not consumed by the Extension's hooks.
				expect(ctx.metrics).toBeUndefined();
			});
		const seen: Array<string> = [];
		await unwrap(
			run(
				new Crust("app")
					.extend(provider)
					.action(async ({ ctx }) => void seen.push(await ctx.metrics)),
				[],
			),
		);
		expect(keys).toEqual([]);
		expect(seen).toEqual(["metrics"]);
	});

	it("providers stay application-wide regardless of chain order", async () => {
		const metrics = defineContext("metrics").setup(() => "metrics");
		const seen: Array<string> = [];
		const child = defineCommand("child", (cmd) =>
			cmd.use(metrics).action(async ({ ctx }) => void seen.push(await ctx.metrics)),
		);
		const provider = defineExtension(ID).add(child).provide(metrics());
		await unwrap(run(new Crust("app").extend(provider), ["child"]));
		expect(seen).toEqual(["metrics"]);
	});
});
