import { describe, expect, it, vi } from "vite-plus/test";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { bagOf, defined, unwrap } from "../../tests/helpers.ts";
import { Crust, defineCommand } from "../command/crust.ts";
import type { AnyCrust } from "../command/crust.ts";
import { execute } from "../command/execute-invocation.ts";
import { snapshot as snapshotApp } from "../command/invocation.ts";
import { run } from "../command/run-invocation.ts";
import type { RunOutcome } from "../command/typed-run.ts";
import type { CaughtError } from "../errors.ts";
import type { OutputStream } from "../types.ts";
import { defineContext } from "./context.ts";
import type { AnyContextFactory, ContextSetup } from "./context.ts";
import { defineExtension } from "./extension.ts";
import { defineFlag } from "./flags.ts";
type MutableDisposable = Partial<Disposable>;

describe("defineContext()", () => {
	it("branches immutable builders without sharing appended declarations", () => {
		const config = defineContext("config").setup(() => "config");
		const logger = defineContext("logger").setup(() => "logger");
		const base = defineContext("db").use(config);
		const flagged = base.flags({ url: { type: "string" } });
		const logged = base.use(logger);
		expect(Object.isFrozen(base)).toBe(true);
		expect(flagged).not.toBe(base);

		const plain = base.setup(() => 0);
		const again = base.setup(() => 0);
		expect(again).not.toBe(plain);
		expect(plain.use).toEqual([config]);
		expect(plain().ownedFlags).toEqual({});
		expect(flagged.setup(() => 0)().ownedFlags).toEqual({ url: { type: "string" } });
		expect(flagged.setup(() => 0).use).toEqual([config]);
		expect(logged.setup(() => 0).use).toEqual([config, logger]);
		expect(logged.setup(() => 0)().ownedFlags).toEqual({});
	});

	it("passes factory options as the second setup parameter, omitted as undefined", async () => {
		const received: Array<unknown> = [];
		const db = defineContext("db").setup((input, options: { url: string } = { url: "default" }) => {
			received.push("options" in input);
			return options.url;
		});
		const app = (instance: ReturnType<typeof db>) =>
			new Crust("cli").provide(instance).action(async ({ ctx }) => received.push(await ctx.db));
		await unwrap(run(app(db({ url: "given" })), []));
		await unwrap(run(app(db()), []));
		expect(received).toEqual([false, "given", false, "default"]);
	});

	it("resolves widened .use() spreads", async () => {
		const config = defineContext("config").setup(() => "config");
		const deps: Array<AnyContextFactory> = [config];
		const dynamic = defineContext("dynamic")
			.use(...deps)
			.setup(async ({ ctx }) => await ctx.config);
		expect(
			defineContext("empty")
				.use()
				.setup(() => 0).use,
		).toEqual([]);

		// Open closures compile; the consuming availability check rejects them at .provide().
		const independent = defineContext("independent").setup(() => 1);
		expect(() => new Crust("missing").provide(independent(), dynamic())).toThrow(
			'No provider for Context "config"',
		);
		await unwrap(
			run(
				new Crust("cli")
					.provide(config(), dynamic())
					.action(async ({ ctx }) => expect(await ctx.dynamic).toBe("config")),
				[],
			),
		);
	});

	it("keeps factory identity, name, and owned flags on called and .of() instances", () => {
		const config = defineContext("config").setup(() => "config");
		const db = defineContext("db")
			.use(config)
			.flags({ url: { type: "string" } })
			.setup(() => "real");
		const real = db();
		const fake = db.of("fake");
		expect(real.factory).toBe(db);
		expect(fake.factory).toBe(db);
		expect(fake.name).toBe(real.name);
		expect(fake.ownedFlags).toBe(real.ownedFlags);
		expect(real.use).toEqual([config]);
		expect(fake.use).toEqual([]);
	});
});

describe("Crust .provide()", () => {
	it("constructs a transitive pull chain", async () => {
		const builtNames: Array<string> = [];
		const base = defineContext("base").setup(() => {
			builtNames.push("base");
			return "base";
		});
		const mid = defineContext("mid")
			.use(base)
			.setup(async ({ ctx }) => {
				const value = await ctx.base;
				builtNames.push("mid");
				return `mid(${value})`;
			});
		const db = defineContext("db")
			.use(mid)
			.setup(async ({ ctx }) => {
				const value = await ctx.mid;
				builtNames.push("db");
				return `db(${value})`;
			});
		const unrelated = defineContext("unrelated").setup(() => {
			builtNames.push("unrelated");
			return "unrelated";
		});

		const seen: Array<string> = [];
		const app = new Crust("cli").provide(base(), mid(), db(), unrelated()).add(
			defineCommand("query", (cmd) =>
				cmd.use(db).action(async ({ ctx }) => {
					seen.push(await ctx.db);
				}),
			),
		);

		await unwrap(run(app, ["query"]));

		// A ≥3-node chain distinguishes true transitivity from a one-hop keep.
		expect(builtNames).toEqual(["base", "mid", "db"]);
		expect(seen).toEqual(["db(mid(base))"]);
	});

	it("constructs an inherited dependency of a self-provided Context", async () => {
		const builtNames: Array<string> = [];
		const session = defineContext("session").setup(() => {
			builtNames.push("session");
			return "session";
		});
		const unrelated = defineContext("unrelated").setup(() => {
			builtNames.push("unrelated");
			return "unrelated";
		});
		const user = defineContext("user")
			.use(session)
			.setup(async ({ ctx }) => {
				const value = await ctx.session;
				builtNames.push("user");
				return `user(${value})`;
			});

		const seen: Array<string> = [];
		const app = new Crust("cli").provide(session(), unrelated()).add(
			defineCommand("account", (cmd) =>
				cmd
					.use(session)
					.provide(user())
					.action(async ({ ctx }) => {
						seen.push(await ctx.user);
					}),
			),
		);

		await unwrap(run(app, ["account"]));

		expect(builtNames).toEqual(["session", "user"]);
		expect(seen).toEqual(["user(session)"]);
	});

	it("keeps a provider's flags private to its branch even after a failed registration", async () => {
		const port = defineContext("server")
			.flags({ port: { type: "number" } })
			.setup(() => 1);
		const base = new Crust("cli").flags({ verbose: { type: "boolean" } });
		const conflict = defineContext("logger")
			.flags({ verbose: { type: "boolean" } })
			.setup(() => 2);
		expect(() => base.provide(port(), conflict())).toThrow("collides");
		const withPort = base.provide(port());
		expect(Object.keys((await snapshotApp(withPort)).flags)).toEqual(["verbose", "port"]);
		expect(Object.keys((await snapshotApp(base)).flags)).toEqual(["verbose"]);
	});

	it("throws DEFINITION when .provide() owns a colliding flag", () => {
		const owner = defineContext("owner")
			.flags({ mode: { type: "string" } })
			.setup(() => ({}));
		const app = new Crust("cli").flags({ mode: { type: "string" } });

		expect(() => app.provide(owner())).toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				details: { subject: "flag", name: "mode", reason: "flag-collision" },
			}),
		);
	});

	it("does not backfill added children with later parent provides", async () => {
		const late = defineContext("late").setup(() => "late");
		const app = new Crust("cli")
			.add(defineCommand("status", (command) => command.action(({ ctx }) => "late" in ctx)))
			.provide(late());

		expect(await run(app, ["status"])).toMatchObject({ status: "completed", result: false });
	});
});

const apiKey = defineFlag({ type: "string", short: "k", aliases: ["token"] });

const sectionCollision = (command: string, name: string) => ({
	code: "DEFINITION",
	message: `Context "${name}" section "Environment" duplicates a section on command "${command}"`,
	details: { subject: "context", name, reason: "duplicate-section" },
});

describe("Context-owned sections", () => {
	const envSection = { title: "Environment", body: "APP_TOKEN  API token" };
	const sectioned = (name = "env") => {
		let setups = 0;
		const factory = defineContext(name)
			.sections(envSection)
			.setup(() => ++setups);
		return { factory, setups: () => setups };
	};

	it("retains frozen validated sections on factory and .of() instances", () => {
		const sections = [{ title: "Environment", body: "APP_TOKEN", except: ["man"] as const }];
		const builder = defineContext("env").sections(...sections);
		defined(sections[0], "a first section").title = "Mutated";
		sections.length = 0;
		const env = builder.setup(() => 1);

		for (const instance of [env(), env.of(2)]) {
			expect(instance.sections).toEqual([
				{ title: "Environment", body: "APP_TOKEN", except: ["man"] },
			]);
			expect(Object.isFrozen(instance.sections)).toBe(true);
			expect(Object.isFrozen(instance.sections[0])).toBe(true);
			expect(Object.isFrozen(instance.sections[0]?.except)).toBe(true);
		}
		expect(env().sections).toBe(env.of(3).sections);
		expect(defineContext("plain").setup(() => 1)().sections).toEqual([]);
	});

	it("appends sections without mutating sibling builders or losing flags and dependencies", async () => {
		const config = defineContext("config").setup(() => "configured");
		const base = defineContext("env").sections(envSection);
		const notes = { title: "Notes", body: "Setup notes" };
		const extended = base
			.use(config)
			.sections(notes)
			.flags({ port: { type: "number", default: 3000 } })
			.sections()
			.setup(async ({ ctx, flags }) => `${await ctx.config}:${flags.port}`);
		const sibling = base.sections({ title: "Other", body: "Other notes" }).setup(() => 0);

		expect(Object.isFrozen(base)).toBe(true);
		expect(base.setup(() => 0)().sections).toEqual([envSection]);
		expect(sibling().sections.map(({ title }) => title)).toEqual(["Environment", "Other"]);
		expect(extended().sections).toEqual([envSection, notes]);
		await expect(
			run(
				new Crust("cli").provide(config(), extended()).action(({ ctx }) => ctx.env),
				[],
			),
		).resolves.toMatchObject({ status: "completed", result: "configured:3000" });
	});

	it("rejects invalid sections at declaration with Context attribution", () => {
		for (const section of [
			{ title: " ", body: "body" },
			{ title: "Multi\nline", body: "body" },
			{ title: "Title", body: "" },
		]) {
			expect(() => defineContext("env").sections(section)).toThrow(
				expect.objectContaining({
					code: "DEFINITION",
					message: 'Context "env" contains invalid documentation sections',
					details: { subject: "context", name: "env", reason: "invalid-sections" },
				}),
			);
		}
	});

	it("documents the root once, after static sections, without lazy setup", async () => {
		const { factory: env, setups } = sectioned();
		const app = new Crust("cli", { sections: [{ title: "Notes", body: "Root notes" }] })
			.provide(env())
			.add(defineCommand("db", (db) => db.use(env).action(async ({ ctx }) => await ctx.env)));

		const snapshot = await snapshotApp(app);
		expect(snapshot.meta.sections).toEqual([{ title: "Notes", body: "Root notes" }, envSection]);
		expect(Object.isFrozen(snapshot.meta.sections)).toBe(true);
		expect(snapshot.subCommands.db?.meta.sections).toBeUndefined();
		expect(setups()).toBe(0);
		expect(await run(app, ["db"])).toMatchObject({ status: "completed", result: 1 });
	});

	it("documents only the subtree command where it is provided, not descendants", async () => {
		const { factory: env } = sectioned();
		const app = new Crust("cli")
			.add(
				defineCommand("db", { sections: [{ title: "Notes", body: "Database" }] }, (db) =>
					db.provide(env()).add(defineCommand("migrate", (migrate) => migrate.action(() => {}))),
				),
			)
			.command("inline", (inline) => inline.provide(env.of(0)).action(() => {}));

		const snapshot = await snapshotApp(app);
		expect(snapshot.meta.sections).toBeUndefined();
		expect(snapshot.subCommands.db?.meta.sections).toEqual([
			{ title: "Notes", body: "Database" },
			envSection,
		]);
		expect(snapshot.subCommands.db?.subCommands.migrate?.meta.sections).toBeUndefined();
		expect(snapshot.subCommands.inline?.meta.sections).toEqual([envSection]);
	});

	it("rejects titles colliding with static or other Context sections at preparation", async () => {
		const { factory: env } = sectioned();
		const { factory: other } = sectioned("other");

		// Recorded at .provide(); the check runs where sections merge, at preparation.
		const staticRoot = new Crust("cli", { sections: [envSection] }).provide(env());
		await expect(snapshotApp(staticRoot)).rejects.toThrow(
			expect.objectContaining(sectionCollision("cli", "env")),
		);
		const outcome = await run(
			staticRoot.action(() => {}),
			[],
		);
		expect(outcome).toMatchObject({
			status: "failed",
			error: expect.objectContaining(sectionCollision("cli", "env")),
		});

		const staticChild = new Crust("cli").add(
			defineCommand("db", { sections: [envSection] }, (db) => db.provide(env())),
		);
		await expect(snapshotApp(staticChild)).rejects.toThrow(
			expect.objectContaining(sectionCollision("cli db", "env")),
		);

		const twoContexts = new Crust("cli").provide(env(), other());
		await expect(snapshotApp(twoContexts)).rejects.toThrow(
			expect.objectContaining(sectionCollision("cli", "other")),
		);

		// A parent's Context sections stay on the parent, so a child may reuse the title.
		const nested = new Crust("cli")
			.provide(env())
			.add(defineCommand("db", (db) => db.provide(other())));
		await expect(snapshotApp(nested)).resolves.toBeDefined();
	});

	it("keeps Extension section contributions merging after Context sections", async () => {
		const { factory: env } = sectioned();
		const seen: Array<unknown> = [];
		const docs = defineExtension("docs").sections((snapshot) => {
			seen.push(snapshot.meta.sections);
			return [{ command: [], title: "Environment", body: "More" }];
		});
		const snapshot = await snapshotApp(new Crust("cli").extend(docs).provide(env()));

		expect(seen).toEqual([[envSection]]);
		expect(snapshot.meta.sections).toEqual([envSection, { title: "Environment", body: "More" }]);
	});

	it.each([
		{ sections: [{ title: "Environment", body: "Replacement documentation" }] },
		{ sections: [] },
	])("uses only the replacement Context's sections: $sections", async ({ sections }) => {
		const old = defineContext("env")
			.sections(envSection)
			.setup(() => 1);
		const current = defineContext("env")
			.sections(...sections)
			.setup(() => 2);
		const provider = defineExtension("env-provider").provide(old()).provide(current());
		const app = new Crust("cli").extend(provider).action(({ ctx }) => ctx.env);

		expect(await run(app, [])).toMatchObject({ status: "completed", result: 2 });
		expect((await snapshotApp(app)).meta.sections ?? []).toEqual(sections);
	});

	it("documents Extension-provided Contexts only on the root", async () => {
		const { factory: env } = sectioned();
		const provider = defineExtension("env-provider").provide(env());
		const app = new Crust("cli")
			.extend(provider)
			.add(defineCommand("db", (db) => db.action(() => {})));

		const snapshot = await snapshotApp(app);
		expect(snapshot.meta.sections).toEqual([envSection]);
		expect(snapshot.subCommands.db?.meta.sections).toBeUndefined();

		await expect(
			snapshotApp(new Crust("cli", { sections: [envSection] }).extend(provider)),
		).rejects.toThrow(expect.objectContaining({ code: "DEFINITION" }));
	});
});

const discard = () => {};

describe("Context-owned flags", () => {
	it("installs a propagating cloned flag and exposes its validated value to setup", async () => {
		const seen: Array<unknown> = [];
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(({ flags }) => {
				type _ApiKey = Expect<Equal<(typeof flags)["api-key"], string | undefined>>;
				seen.push(flags["api-key"]);
				return { apiKey: flags["api-key"] };
			});
		const instance = auth();
		expect(instance.ownedFlags["api-key"]).toEqual({
			type: "string",
			short: "k",
			aliases: ["token"],
		});

		const app = new Crust("cli").provide(instance).action(async ({ flags, ctx }) => {
			type _ActionApiKey = Expect<Equal<(typeof flags)["api-key"], string | undefined>>;
			seen.push((await ctx.auth).apiKey);
		});
		await unwrap(run(app, [], { flags: { "api-key": "secret" } }));

		expect(seen).toEqual(["secret", "secret"]);
	});

	it("passes only each Context's owned flags to its setup", async () => {
		const region = defineFlag({ type: "string" });
		const seen: Array<Array<string>> = [];
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(({ flags }) => {
				seen.push(Object.keys(flags));
				return {};
			});
		const location = defineContext("location")
			.flags({ region })
			.setup(({ flags }) => {
				seen.push(Object.keys(flags));
				return {};
			});

		await unwrap(
			run(
				new Crust("cli").provide(auth(), location()).action(async ({ ctx }) => {
					await ctx.auth;
					await ctx.location;
				}),
				[],
				{ flags: { "api-key": "secret", region: "us" } },
			),
		);

		expect(seen).toEqual([["api-key"], ["region"]]);
	});

	it("builds behavior capabilities with the action's injected io", async () => {
		const verbose = defineFlag({ type: "boolean" });
		let setupStdout: OutputStream | undefined;
		let setupStderr: OutputStream | undefined;
		const logging = defineContext("logging")
			.flags({ verbose })
			.setup(({ flags, stdout, stderr }) => {
				type _Stdout = Expect<Equal<typeof stdout, OutputStream>>;
				type _Stderr = Expect<Equal<typeof stderr, OutputStream>>;
				setupStdout = stdout;
				setupStderr = stderr;
				return {
					debug(message: string) {
						if (flags.verbose) {
							stderr(message);
						}
					},
				};
			});
		const messages: Array<string> = [];
		const recordMessage = (chunk: string | Uint8Array) => messages.push(String(chunk));
		const app = new Crust("cli").provide(logging()).action(async ({ ctx, stdout, stderr }) => {
			const log = await ctx.logging;
			expect(setupStdout).toBe(stdout);
			expect(setupStderr).toBe(stderr);
			log.debug("debug");
		});

		await unwrap(
			run(app, [], { flags: { verbose: true } }, { stdout: discard, stderr: recordMessage }),
		);
		expect(messages).toEqual(["debug\n"]);
	});

	it("keeps owned flags when later .flags() calls accumulate local flags", async () => {
		expect.assertions(2);
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(() => ({}));
		const app = new Crust("cli")
			.provide(auth())
			.flags({ verbose: { type: "boolean" } })
			.action(({ flags }) => {
				expect(flags["api-key"]).toBe("secret");
				expect(flags.verbose).toBe(true);
			});

		await unwrap(run(app, [], { flags: { "api-key": "secret", verbose: true } }));
	});

	it("allows one owning factory on sibling command branches", async () => {
		const seen: Array<string> = [];
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(({ flags }) => ({
				apiKey: flags["api-key"],
			}));
		const branch = (name: "first" | "second") =>
			defineCommand(name, (command) =>
				command.provide(auth()).action(async ({ ctx }) => {
					seen.push(`${name}:${(await ctx.auth).apiKey}`);
				}),
			);
		const app = new Crust("cli").add(branch("first"), branch("second"));

		await unwrap(run(app, ["first"], { flags: { "api-key": "one" } }));
		await unwrap(run(app, ["second"], { flags: { "api-key": "two" } }));

		expect(seen).toEqual(["first:one", "second:two"]);
	});
});

const flagsOf = (snapshot: { readonly flags: object }) => Object.keys(snapshot.flags);

describe("Context-owned flags at use sites", () => {
	it("parses them on the provider, inline children, and reusable commands that use the Context", async () => {
		const seen: Array<string> = [];
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(({ flags }) => ({ apiKey: flags["api-key"] }));
		const deploy = defineCommand("deploy", (command) =>
			command.use(auth).action(async ({ ctx, flags }) => {
				type _Typed = Expect<Equal<(typeof flags)["api-key"], string | undefined>>;
				seen.push(String((await ctx.auth).apiKey));
			}),
		);
		const status = defineCommand("status", (command) => command.action(() => "status"));
		const app = new Crust("cli")
			.provide(auth())
			.add(deploy, status)
			.command("inline", (command) =>
				command.action(async ({ ctx }) => {
					seen.push(String((await ctx.auth).apiKey));
				}),
			);

		const snapshot = await snapshotApp(app);
		expect(flagsOf(snapshot)).toEqual(["api-key"]);
		expect(flagsOf(defined(snapshot.subCommands.deploy, "the deploy command"))).toEqual([
			"api-key",
		]);
		expect(flagsOf(defined(snapshot.subCommands.inline, "the inline command"))).toEqual([
			"api-key",
		]);
		expect(flagsOf(defined(snapshot.subCommands.status, "the status command"))).toEqual([]);

		await unwrap(run(app, ["deploy"], { flags: { "api-key": "one" } }));
		await unwrap(run(app, ["inline"], { flags: { "api-key": "two" } }));
		expect(seen).toEqual(["one", "two"]);
		const io = { stdout: { write() {} }, stderr: { write() {} } };
		expect(await execute(app, { argv: ["status", "--api-key", "x"], io })).toBe(2);
		expect(await execute(app, { argv: ["--api-key", "x", "status"], io })).toBe(2);
		await expect(
			// @ts-expect-error -- status does not use auth, so it does not parse --api-key
			unwrap(run(app, ["status"], { flags: { "api-key": "x" } })),
		).rejects.toThrow('Unknown flag "--api-key"');
	});

	it("follows the used Context's own dependencies and reaches inline children of the user", async () => {
		const region = defineFlag({ type: "string", default: "eu" });
		const config = defineContext("config")
			.flags({ region })
			.setup(({ flags }) => flags.region);
		const api = defineContext("api")
			.use(config)
			.flags({ "api-key": apiKey })
			.setup(async ({ ctx, flags }) => `${await ctx.config}:${flags["api-key"]}`);
		const group = defineCommand("group", (command) =>
			command.use(api).command("leaf", (leaf) => leaf.action(async ({ ctx }) => await ctx.api)),
		);
		const app = new Crust("cli").provide(config(), api()).add(group);

		const snapshot = await snapshotApp(app);
		const snapshotGroup = defined(snapshot.subCommands.group, "the group command");
		expect(flagsOf(snapshotGroup)).toEqual(["api-key", "region"]);
		expect(flagsOf(defined(snapshotGroup.subCommands.leaf, "the leaf command"))).toEqual([
			"api-key",
			"region",
		]);
		expect(
			await unwrap(run(app, ["group", "leaf"], { flags: { "api-key": "k", region: "us" } })),
		).toMatchObject({ result: "us:k" });
		// An .of() double skips setup but parses the same flags.
		const doubled = await snapshotApp(
			new Crust("cli").provide(config(), api.of("fake")).add(group),
		);
		expect(flagsOf(defined(doubled.subCommands.group, "the group command"))).toEqual([
			"api-key",
			"region",
		]);
	});

	it("puts an Extension-provided Context's flags on the root and the commands that use it", async () => {
		const confirm = defineContext("confirm")
			.flags({ yes: { type: "boolean" } })
			.setup(({ flags }) => flags.yes === true);
		const ext = defineExtension("confirm").provide(confirm());
		const remove = defineCommand("remove", (command) =>
			command.use(confirm).action(async ({ ctx }) => await ctx.confirm),
		);
		const list = defineCommand("list", (command) => command.action(() => "list"));
		const app = new Crust("cli").extend(ext).add(remove, list);

		const snapshot = await snapshotApp(app);
		expect(flagsOf(snapshot)).toEqual(["yes"]);
		expect(flagsOf(defined(snapshot.subCommands.remove, "the remove command"))).toEqual(["yes"]);
		expect(flagsOf(defined(snapshot.subCommands.list, "the list command"))).toEqual([]);
		expect(await unwrap(run(app, ["remove"], { flags: { yes: true } }))).toMatchObject({
			result: true,
		});
	});

	it("parses them on commands that .use() the Extension, by value or factory, and their inline children", async () => {
		const confirm = defineContext("confirm")
			.flags({ yes: { type: "boolean" } })
			.setup(({ flags }) => flags.yes === true);
		const byValue = defineExtension("confirm").provide(confirm());
		const byFactory = byValue.factory((extension) => extension);
		const list = defineCommand("list", (command) => command.action(() => "list"));
		const removeByValue = defineCommand("remove", (command) =>
			command
				.use(byValue)
				.command("all", (all) => all.action(async ({ ctx }) => await ctx.confirm))
				.action(async ({ ctx, flags }) => {
					type _Typed = Expect<Equal<(typeof flags)["yes"], boolean | undefined>>;
					return await ctx.confirm;
				}),
		);
		const removeByFactory = defineCommand("remove", (command) =>
			command
				.use(byFactory)
				.command("all", (all) => all.action(async ({ ctx }) => await ctx.confirm))
				.action(async ({ ctx, flags }) => {
					type _Typed = Expect<Equal<(typeof flags)["yes"], boolean | undefined>>;
					return await ctx.confirm;
				}),
		);
		const apps = [
			new Crust("cli").extend(byValue).add(removeByValue, list),
			new Crust("cli").extend(byFactory()).add(removeByFactory, list),
		] as const;

		for (const app of apps) {
			const snapshot = await snapshotApp(app);
			const remove = defined(snapshot.subCommands.remove, "the remove command");
			expect(flagsOf(remove)).toEqual(["yes"]);
			expect(flagsOf(defined(remove.subCommands.all, "the all command"))).toEqual(["yes"]);
			expect(flagsOf(defined(snapshot.subCommands.list, "the list command"))).toEqual([]);
			expect(await unwrap(run(app, ["remove"], { flags: { yes: true } }))).toMatchObject({
				result: true,
			});
			expect(await unwrap(run(app, ["remove", "all"], { flags: { yes: true } }))).toMatchObject({
				result: true,
			});
			await expect(
				// @ts-expect-error -- list does not use the Extension, so it does not parse --yes
				unwrap(run(app, ["list"], { flags: { yes: true } })),
			).rejects.toThrow('Unknown flag "--yes"');
		}
	});

	it("parses and types the flags of an Extension-provided Context's dependencies on .use() of the Extension", async () => {
		const config = defineContext("config")
			.flags({ region: { type: "string", required: true } })
			.setup(({ flags }) => flags.region);
		const api = defineContext("api")
			.use(config)
			.setup(async ({ ctx }) => `api:${await ctx.config}`);
		const byValue = defineExtension("api").provide(api());
		const byFactory = byValue.factory((extension) => extension);
		const valueUser = defineCommand("call", (command) =>
			command.use(byValue).action(async ({ ctx, flags }) => {
				type _Typed = Expect<Equal<typeof flags.region, string>>;
				return await ctx.api;
			}),
		);
		const factoryUser = defineCommand("call", (command) =>
			command.use(byFactory).action(async ({ ctx, flags }) => {
				type _Typed = Expect<Equal<typeof flags.region, string>>;
				return await ctx.api;
			}),
		);
		const apps = [
			new Crust("cli").provide(config()).extend(byValue).add(valueUser),
			new Crust("cli").provide(config()).extend(byFactory()).add(factoryUser),
		] as const;

		for (const app of apps) {
			expect(
				flagsOf(defined((await snapshotApp(app)).subCommands.call, "the call command")),
			).toEqual(["region"]);
			expect(await unwrap(run(app, ["call"], { flags: { region: "eu" } }))).toMatchObject({
				result: "api:eu",
			});
		}
	});

	it("puts the flags of Contexts an Extension hook uses on every command", async () => {
		for (const source of ["extension", "app"] as const) {
			const seen: Array<unknown> = [];
			const confirm = defineContext("confirm")
				.flags({ yes: { type: "boolean" } })
				.setup(({ flags }) => flags.yes === true);
			const base = defineExtension("confirm")
				.use(confirm)
				.postRun(async ({ ctx }) => void seen.push(await ctx.confirm));
			const list = defineCommand("list", (command) => command.action(() => "list"));
			// The two registrations differ in type: only a provided Context's flags are the Extension's.
			const app: AnyCrust =
				source === "extension"
					? new Crust("cli").extend(base.provide(confirm())).add(list)
					: new Crust("cli").provide(confirm()).extend(base).add(list);

			const snapshot = await snapshotApp(app);
			expect(flagsOf(defined(snapshot.subCommands.list, "the list command"))).toEqual(["yes"]);
			await unwrap(run(app, ["list"], { flags: { yes: true } }));
			expect(seen).toEqual([true]);
		}
	});

	it("stops inline inheritance at a reusable command below an inline one", async () => {
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(() => "auth");
		const status = defineCommand("status", (command) => command.action(() => "status"));
		const app = new Crust("cli")
			.provide(auth())
			.command("group", (group) =>
				group.add(status).command("leaf", (leaf) => leaf.action(() => "leaf")),
			);

		const group = defined((await snapshotApp(app)).subCommands.group, "the group command");
		expect(flagsOf(group)).toEqual(["api-key"]);
		expect(flagsOf(defined(group.subCommands.leaf, "the leaf command"))).toEqual(["api-key"]);
		expect(flagsOf(defined(group.subCommands.status, "the status command"))).toEqual([]);
		await unwrap(run(app, ["group", "leaf"], { flags: { "api-key": "k" } }));
		await expect(
			// @ts-expect-error -- the reusable status does not use auth
			unwrap(run(app, ["group", "status"], { flags: { "api-key": "k" } })),
		).rejects.toThrow('Unknown flag "--api-key"');
	});

	// oxlint-disable-next-line vitest/expect-expect -- `unwrap` throws when a run fails.
	it("gives inline commands an Extension-provided Context's flags in either attachment order", async () => {
		const confirm = defineContext("confirm")
			.flags({ yes: { type: "boolean" } })
			.setup(({ flags }) => flags.yes === true);
		const ext = defineExtension("confirm").provide(confirm());
		const before = new Crust("cli")
			.command("early", (command) =>
				command.command("nested", (nested) => nested.action(() => "nested")).action(() => "early"),
			)
			.extend(ext);
		const after = new Crust("cli")
			.extend(ext)
			.command("early", (command) =>
				command.command("nested", (nested) => nested.action(() => "nested")).action(() => "early"),
			);

		await unwrap(run(before, ["early"], { flags: { yes: true } }));
		await unwrap(run(before, ["early", "nested"], { flags: { yes: true } }));
		await unwrap(run(after, ["early"], { flags: { yes: true } }));
		await unwrap(run(after, ["early", "nested"], { flags: { yes: true } }));
	});

	it("lets a command provide a Context it uses, reusing the used Context's flags", async () => {
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(({ flags }) => `auth:${flags["api-key"]}`);
		const local = defineCommand("local", (command) =>
			command
				.use(auth)
				.provide(auth())
				.action(async ({ ctx }) => await ctx.auth),
		);
		const app = new Crust("cli").provide(auth()).add(local);

		expect(
			flagsOf(defined((await snapshotApp(app)).subCommands.local, "the local command")),
		).toEqual(["api-key"]);
		expect(await unwrap(run(app, ["local"], { flags: { "api-key": "k" } }))).toMatchObject({
			result: "auth:k",
		});
		// A same-name provider with another definition of the flag only the runtime sees: the types
		// do not track flags per Context name.
		const other = defineContext("auth")
			.flags({ "api-key": { type: "number" } })
			.setup(() => "other");
		const conflicting = defineCommand("local", (command) => command.use(auth).provide(other()));
		await expect(
			snapshotApp(new Crust("cli").provide(auth()).add(conflicting)),
		).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "context", name: "auth", reason: "context-flags-not-parsed" },
		});
	});

	it("rejects a same-name provider that owns flags the declared Context does not", async () => {
		const declared = defineContext("auth").setup(() => "declared");
		const supplied = defineContext("auth")
			.flags({ offline: { type: "boolean", required: true } })
			.setup(() => "supplied");
		const notParsed = {
			code: "DEFINITION",
			details: { subject: "context", name: "auth", reason: "context-flags-not-parsed" },
		};
		const cmd = defineCommand("cmd", (command) => command.use(declared));
		const leaf = defineCommand("leaf", (command) => command.use(declared));
		const group = defineCommand("group", (command) => command.use(declared).add(leaf));
		const fromExtension = defineExtension("auth").provide(supplied());
		const hooked = defineExtension("audit").use(declared);
		const list = defineCommand("list", (command) => command.action(() => "list"));
		const apps = [
			new Crust("cli").provide(supplied()).add(cmd),
			// A reusable command nested in another resolves the providers of the whole path.
			new Crust("cli").provide(supplied()).add(group),
			// Extension providers replace root providers made before `.extend()`, in either order.
			// @ts-expect-error -- TypeScript rejects the replacement too (FIX_DUPLICATE_CONTEXT)
			new Crust("cli").provide(declared()).add(cmd).extend(fromExtension),
			// @ts-expect-error -- TypeScript rejects the replacement too (FIX_DUPLICATE_CONTEXT)
			new Crust("cli").provide(declared()).extend(fromExtension).add(cmd),
			// Hooks use the Context on every command, which resolves the same provider.
			new Crust("cli").provide(supplied()).extend(hooked).add(list),
		];
		for (const app of apps) {
			await expect(snapshotApp(app)).rejects.toMatchObject(notParsed);
		}
		await expect(snapshotApp(new Crust("cli").provide(supplied()).add(cmd))).rejects.toThrow(
			'Context "auth" provided to command "cmd" does not own the same flags as the Context "auth" it declares with .use()',
		);
		// The root, which provides it, parses its flags; a command that does not use it is unaffected.
		const fine = await snapshotApp(new Crust("cli").provide(supplied()).add(list));
		expect(flagsOf(fine)).toEqual(["offline"]);
		// A later root provider shadows the Extension's, so the command resolves the declared one.
		const shadowed = new Crust("cli")
			.extend(fromExtension)
			// @ts-expect-error -- TypeScript rejects the shadowing too (FIX_DUPLICATE_CONTEXT)
			.provide(declared());
		await expect(snapshotApp(shadowed.add(cmd))).resolves.toBeDefined();
	});

	it("rejects a same-name provider whose dependencies own flags the use site does not parse", async () => {
		const config = defineContext("config")
			.flags({ region: { type: "string", required: true } })
			.setup(() => "config");
		const declared = defineContext("auth").setup(() => "declared");
		const supplied = defineContext("auth")
			.use(config)
			.setup(() => "supplied");
		const cmd = defineCommand("cmd", (command) => command.use(declared));
		await expect(
			snapshotApp(new Crust("cli").provide(config(), supplied()).add(cmd)),
		).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "context", name: "config", reason: "context-flags-not-parsed" },
		});
		// Declaring the dependency too makes the command parse its flags.
		const both = defineCommand("cmd", (command) => command.use(declared, config));
		const app = new Crust("cli").provide(config(), supplied()).add(both);
		expect(flagsOf(defined((await snapshotApp(app)).subCommands.cmd, "the cmd command"))).toEqual([
			"region",
		]);
		// So does an Extension whose hooks use it: every command parses its flags.
		const reading = defineCommand("cmd", (command) =>
			command.use(declared).action(async ({ ctx }) => await ctx.auth),
		);
		const hooked = defineExtension("config-hook")
			.use(config)
			.preRun(() => {});
		const hookedApp = new Crust("cli").provide(config(), supplied()).extend(hooked).add(reading);
		expect(
			flagsOf(defined((await snapshotApp(hookedApp)).subCommands.cmd, "the cmd command")),
		).toEqual(["region"]);
		expect(await unwrap(run(hookedApp, ["cmd"], { flags: { region: "eu" } }))).toMatchObject({
			result: "supplied",
		});
	});

	it("accepts a same-name provider only with exactly the declared flag definitions", async () => {
		const mode = defineFlag({ type: "string", default: "a" });
		const declared = defineContext("mode")
			.flags({ mode })
			.setup(({ flags }) => `declared:${flags.mode}`);
		const group = defineCommand("group", (command) =>
			command
				.use(declared)
				.action(async ({ ctx, flags }) => [flags.mode, await ctx.mode])
				.command("leaf", (leaf) => leaf.action(async ({ ctx }) => await ctx.mode)),
		);
		// Another factory with equal definitions, or a `.of()` double, replaces it.
		const same = defineContext("mode")
			.flags({ mode: { type: "string", default: "a" } })
			.setup(({ flags }) => `same:${flags.mode}`);
		const sameApp = new Crust("cli").provide(same()).add(group);
		expect(await unwrap(run(sameApp, ["group"], { flags: { mode: "x" } }))).toMatchObject({
			result: ["x", "same:x"],
		});
		expect(await unwrap(run(sameApp, ["group", "leaf"]))).toMatchObject({ result: "same:a" });
		const double = new Crust("cli").provide(declared.of("double")).add(group);
		expect(await unwrap(run(double, ["group"]))).toMatchObject({ result: ["a", "double"] });

		// Any other definition, a missing flag, or an extra one is a definition error.
		const others = [
			defineContext("mode").flags({ mode: { type: "string", default: "b" } }),
			defineContext("mode").flags({ mode: { type: "string", default: "a", short: "m" } }),
			defineContext("mode").flags({ mode: { type: "number", default: 1 } }),
			defineContext("mode"),
			defineContext("mode").flags({ mode, extra: { type: "boolean" } }),
		].map((builder) => builder.setup(() => "other"));
		for (const other of others) {
			await expect(snapshotApp(new Crust("cli").provide(other()).add(group))).rejects.toMatchObject(
				{
					code: "DEFINITION",
					details: { subject: "context", name: "mode", reason: "context-flags-not-parsed" },
				},
			);
		}
		await expect(
			snapshotApp(new Crust("cli").provide(defined(others[0], "a first Context")()).add(group)),
		).rejects.toThrow(
			"change the declared Context, or provide the same factory (for example its .of())",
		);
	});

	it("keeps installed flags of a same-name root provider beside an Extension provider", async () => {
		const old = defineContext("auth")
			.flags({ old: { type: "string" } })
			.setup(() => 1);
		const current = defineContext("auth")
			.flags({ current: { type: "string" } })
			.setup(() => 1);
		const ext = defineExtension("auth").provide(current()).use(current);
		const list = defineCommand("list", (command) => command.action(() => "list"));
		// @ts-expect-error -- TypeScript rejects the replacement too (FIX_DUPLICATE_CONTEXT)
		const app = new Crust("cli").provide(old()).extend(ext);
		const snapshot = await snapshotApp(app.add(list));
		expect(flagsOf(snapshot).toSorted()).toEqual(["current", "old"]);
		expect(flagsOf(defined(snapshot.subCommands.list, "the list command"))).toEqual(["current"]);
	});

	it("shares the flags of a used Context's dependency that the command provides", async () => {
		const config = defineContext("config")
			.flags({ region: { type: "string" } })
			.setup(() => 1);
		const plain = defineContext("auth").setup(() => 1);
		const dependent = defineContext("auth")
			.use(config)
			.setup(() => 1);
		// `plain` is visited first under the same name; `dependent`'s dependency is still declared.
		const cmd = defineCommand("cmd", (command) => command.use(plain, dependent).provide(config()));
		const snapshot = await snapshotApp(new Crust("cli").provide(plain(), config()).add(cmd));
		expect(flagsOf(defined(snapshot.subCommands.cmd, "the cmd command"))).toEqual(["region"]);
	});

	it("compares a same-name provider's flag schemas by identity", async () => {
		const standard = {
			version: 1 as const,
			vendor: "test",
			validate: (value: unknown) => ({ value }),
		};
		const schema = { "~standard": standard };
		const lookalike = { "~standard": standard };
		const declared = defineContext("mode")
			.flags({ mode: { type: "string", schema } })
			.setup(() => "declared");
		const cmd = defineCommand("cmd", (command) =>
			command.use(declared).action(async ({ ctx }) => await ctx.mode),
		);
		const same = defineContext("mode")
			.flags({ mode: { type: "string", schema } })
			.setup(() => "same");
		const other = defineContext("mode")
			.flags({ mode: { type: "string", schema: lookalike } })
			.setup(() => "other");
		expect(await unwrap(run(new Crust("cli").provide(same()).add(cmd), ["cmd"]))).toMatchObject({
			result: "same",
		});
		await expect(snapshotApp(new Crust("cli").provide(other()).add(cmd))).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "context", name: "mode", reason: "context-flags-not-parsed" },
		});
	});

	it("rejects an inline child declaring a same-name Context whose flags differ from the inherited ones", async () => {
		const first = defineContext("mode")
			.flags({ mode: { type: "string", default: "a" } })
			.setup(({ flags }) => flags.mode);
		const second = defineContext("mode")
			.flags({ mode: { type: "number", default: 42 } })
			.setup(({ flags }) => flags.mode.toFixed(0));
		const app = new Crust("cli").provide(first()).command("child", (command) =>
			command
				.use(second)
				.provide(second())
				.action(async ({ ctx }) => await ctx.mode),
		);
		await expect(snapshotApp(app)).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "context", name: "mode", reason: "context-flags-not-parsed" },
		});
		expect(await run(app, ["child"])).toMatchObject({
			status: "failed",
			error: { code: "DEFINITION" },
		});
		// The same flags, inherited and declared, are shared.
		const same = new Crust("cli")
			.provide(first())
			.command("child", (command) => command.use(first).action(async ({ ctx }) => await ctx.mode));
		expect(await unwrap(run(same, ["child"]))).toMatchObject({ result: "a" });
	});

	it("checks a used Context against a same-name provider of an inline child", async () => {
		const declared = defineContext("mode")
			.flags({ mode: { type: "string" } })
			.setup(() => "declared");
		const flagless = defineContext("mode").setup(() => "flagless");
		const group = (provider: typeof declared | typeof flagless) =>
			defineCommand("group", (command) =>
				command
					.use(declared)
					.command("leaf", (leaf) =>
						leaf.command("deep", (deep) =>
							deep.provide(provider.of("replaced")).action(async ({ ctx }) => await ctx.mode),
						),
					),
			);
		const app = new Crust("cli").provide(declared()).add(group(declared));
		expect(await unwrap(run(app, ["group", "leaf", "deep"]))).toMatchObject({ result: "replaced" });
		await expect(
			snapshotApp(new Crust("cli").provide(declared()).add(group(flagless))),
		).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "context", name: "mode", reason: "context-flags-not-parsed" },
		});
	});

	it("checks every declared same-name Context against the provider, in any order", async () => {
		const optional = defineContext("mode")
			.flags({ mode: { type: "string" } })
			.setup(() => "optional");
		const defaulted = defineContext("mode")
			.flags({ mode: { type: "string", default: "a" } })
			.setup(() => "defaulted");
		const equal = defineContext("mode")
			.flags({ mode: { type: "string", default: "a" } })
			.setup(() => "equal");
		const commands = {
			batched: defineCommand("cmd", (command) => command.use(optional, defaulted)),
			reversed: defineCommand("cmd", (command) => command.use(defaulted, optional)),
			chained: defineCommand("cmd", (command) => command.use(optional).use(defaulted)),
			chainedReversed: defineCommand("cmd", (command) => command.use(defaulted).use(optional)),
		};
		for (const [order, cmd] of Object.entries(commands)) {
			await expect(
				snapshotApp(new Crust("cli").provide(defaulted()).add(cmd)),
				order,
			).rejects.toMatchObject({
				code: "DEFINITION",
				details: { subject: "context", name: "mode", reason: "context-flags-not-parsed" },
			});
		}
		// Declarations owning the same flags pass whichever one provides.
		const both = defineCommand("cmd", (command) =>
			command.use(defaulted, equal).action(({ flags }) => flags.mode),
		);
		const reversed = defineCommand("cmd", (command) =>
			command
				.use(equal)
				.use(defaulted)
				.action(({ flags }) => flags.mode),
		);
		for (const cmd of [both, reversed]) {
			for (const provider of [defaulted(), equal()]) {
				const app = new Crust("cli").provide(provider).add(cmd);
				expect(await unwrap(run(app, ["cmd"], { flags: { mode: "x" } }))).toMatchObject({
					result: "x",
				});
			}
		}
	});

	it("follows a used Context's dependencies even when the command provides it", async () => {
		const region = defineFlag({ type: "string" });
		const config = defineContext("config")
			.flags({ region })
			.setup(({ flags }) => flags.region);
		const api = defineContext("api")
			.use(config)
			.setup(async ({ ctx }) => await ctx.config);
		const cmd = defineCommand("cmd", (command) =>
			command
				.provide(api.of("fake"))
				.use(api, config)
				.action(async ({ ctx }) => await ctx.config),
		);
		const app = new Crust("cli").provide(config(), api()).add(cmd);

		expect(flagsOf(defined((await snapshotApp(app)).subCommands.cmd, "the cmd command"))).toEqual([
			"region",
		]);
		expect(await unwrap(run(app, ["cmd"], { flags: { region: "us" } }))).toMatchObject({
			result: "us",
		});
	});

	it("rejects pulling a flag-owning Context on a command that does not parse its flags", async () => {
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(() => "auth");
		const status = defineCommand("status", (command) =>
			// Untyped access: TypeScript only exposes `ctx.auth` after `.use(auth)`.
			command.action(async ({ ctx }) => await bagOf(ctx).auth),
		);
		const outcome = await run(new Crust("cli").provide(auth()).add(status), ["status"]);

		expect(outcome).toMatchObject({
			status: "failed",
			error: {
				code: "DEFINITION",
				details: { subject: "context", name: "auth", reason: "context-flags-not-parsed" },
			},
		});
		expect(outcome.status === "failed" && String(outcome.error)).toContain(".use(auth)");
	});
});

describe("Context setup dependencies", () => {
	it("only constructs conditionally pulled dependencies", async () => {
		let setups = 0;
		const remote = defineContext("remote").setup(() => ({ id: ++setups }));
		const cache = defineContext("cache")
			.use(remote)
			.setup(async ({ ctx }, pull: boolean) => (pull ? await ctx.remote : { id: 0 }));

		await unwrap(
			run(
				new Crust("cli").provide(remote(), cache(false)).action(async ({ ctx }) => {
					await ctx.cache;
				}),
				[],
			),
		);
		expect(setups).toBe(0);
		await unwrap(
			run(
				new Crust("cli").provide(remote(), cache(true)).action(async ({ ctx }) => {
					await ctx.cache;
				}),
				[],
			),
		);
		expect(setups).toBe(1);
	});

	it("shares dependencies in a concurrent diamond without reporting a cycle", async () => {
		expect.assertions(2);
		let baseSetups = 0;
		const base = defineContext("base").setup(async () => ({ id: ++baseSetups }));
		const left = defineContext("left")
			.use(base)
			.setup(async ({ ctx }) => (await ctx.base).id);
		const right = defineContext("right")
			.use(base)
			.setup(async ({ ctx }) => (await ctx.base).id);
		const top = defineContext("top")
			.use(left, right)
			.setup(async ({ ctx }) => Promise.all([ctx.left, ctx.right]));
		await unwrap(
			run(
				new Crust("cli").provide(top(), right(), base(), left()).action(async ({ ctx }) => {
					expect(await ctx.top).toEqual([1, 1]);
				}),
				[],
			),
		);
		expect(baseSetups).toBe(1);
	});

	it("lets .of() cut the dependency graph while retaining owned flags", async () => {
		expect.assertions(1);
		const token = defineFlag({ type: "string" });
		const missing = defineContext("missing").setup(() => "real");
		const db = defineContext("db")
			.use(missing)
			.flags({ token })
			.setup(async ({ ctx }) => await ctx.missing);
		const app = new Crust("cli").provide(db.of("fake")).action(async ({ ctx }) => {
			expect(await ctx.db).toBe("fake");
		});
		await unwrap(run(app, [], { flags: { token: "x" } }));
	});

	it("exposes the typed transitive closure above an .of() cut", async () => {
		expect.assertions(1);
		const config = defineContext("config").setup(() => ({ url: "memory://" }));
		const db = defineContext("db")
			.use(config)
			.setup(async ({ ctx }) => ({
				url: (await ctx.config).url,
			}));
		const report = defineContext("report")
			.use(db)
			.setup(async ({ ctx }) => {
				// The type-level closure includes config even when db is provided as a
				// .of() double; the runtime bag must match it.
				const url = (await ctx.config).url;
				return `report:${url}`;
			});
		await unwrap(
			run(
				new Crust("cli")
					.provide(db.of({ url: "fake" }), config(), report())
					.action(async ({ ctx }) => expect(await ctx.report).toBe("report:memory://")),
				[],
			),
		);
	});

	it("fails loud when a setup reads a transitive dependency above an .of() cut that is unprovided", async () => {
		const config = defineContext("config").setup(() => "config");
		const db = defineContext("db")
			.use(config)
			.setup(async ({ ctx }) => await ctx.config);
		const report = defineContext("report")
			.use(db)
			.setup(async ({ ctx }) => await ctx.config);
		// The `.of()` value needs nothing, so preparing the app demands no config; the read fails.
		const app = new Crust("cli")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- provides `report` without the `config` its setup reads, which the types reject, to reach the run-time check
			.provide(db.of("fake"), report() as never)
			.action(async ({ ctx }) => await (ctx as Record<string, Promise<unknown>>).report);

		await expect(unwrap(run(app, []))).rejects.toThrow('No provider for Context "config"');
	});

	it("reads a Context an Extension hook names beside an .of() double that uses it", async () => {
		const config = defineContext("config").setup(() => "memory://");
		const db = defineContext("db")
			.use(config)
			.setup(async ({ ctx }) => await ctx.config);
		let seen: string | undefined;
		const observer = defineExtension("of-cut-observer")
			.use(db, config)
			.setup(async ({ ctx }) => {
				seen = await ctx.config;
			});
		await unwrap(run(new Crust("cli").provide(db.of("fake"), config()).extend(observer), []));
		expect(seen).toBe("memory://");
	});
});

describe("Context dependency runtime boundaries", () => {
	it("rejects a hook dependency absent from a stale child path", async () => {
		const logger = defineContext("logger").setup(() => "logger");
		const child = defineCommand("child", (builder) => builder.action(() => {}));
		const observer = defineExtension("observer")
			.use(logger)
			.preRun(async ({ ctx }) => {
				await ctx.logger;
			});
		// .provide() is positional (flag scoping): the child added before it never
		// inherits logger, so the hook's pull on that path fails loud lazily even
		// though .extend() typechecked against the root's final Ctx.
		const app = new Crust("cli")
			.add(child)
			.provide(logger())
			.extend(observer)
			.action(() => {});

		await expect(unwrap(run(app, ["child"]))).rejects.toMatchObject({
			details: { name: "logger", reason: "missing-context" },
		});
		// The root path is healthy: logger was provided before .extend().
		await expect(run(app, [])).resolves.toMatchObject({ status: "completed", result: undefined });
	});

	it("keeps a child's locally provided Context over a root Extension provider", async () => {
		const service = defineContext("service").setup(() => "extension");
		const values: Array<string> = [];
		const child = defineCommand("child", (builder) =>
			builder
				.provide(service.of("local"))
				.action(async ({ ctx }) => void values.push(await ctx.service)),
		);
		const provider = defineExtension("provider").provide(service());
		// ValidateExtensionProvides sees only the root Ctx (Tree carries no context
		// names), so this composition typechecks; the child's local provider is
		// more specific and must win on its own path.
		const app = new Crust("cli")
			.add(child)
			.extend(provider)
			.action(async ({ ctx }) => void values.push(await ctx.service));

		await unwrap(run(app, ["child"]));
		await unwrap(run(app, []));
		expect(values).toEqual(["local", "extension"]);
	});

	it("accepts an Extension dependency provided by an earlier .extend() call", async () => {
		const logger = defineContext("logger").setup(() => "logger");
		const providerExtension = defineExtension("provider").provide(logger());
		let seen: string | undefined;
		const consumerExtension = defineExtension("consumer")
			.use(logger)
			.setup(async ({ ctx }) => {
				seen = await ctx.logger;
			});
		await unwrap(run(new Crust("cli").extend(providerExtension).extend(consumerExtension), []));
		expect(seen).toBe("logger");
	});

	it("keeps dynamic cycle detection for untyped Context instances", async () => {
		const aFactory = defineContext("a").setup(() => "a");
		const bFactory = defineContext("b").setup(() => "b");
		const a = defineContext("a")
			.use(bFactory)
			.setup(async ({ ctx }) => await ctx.b);
		const b = defineContext("b")
			.use(aFactory)
			.setup(async ({ ctx }) => await ctx.a);
		const app = new Crust("cli").provide(a(), b()).action(async ({ ctx }) => {
			await ctx.a;
		});

		await expect(unwrap(run(app, []))).rejects.toMatchObject({
			details: { reason: "context-cycle" },
		});
	});
});

describe("lazy Context bags", () => {
	it("memoizes a degraded value a setup returned after catching the flag-phase rejection", async () => {
		const token = defineFlag({ type: "string" });
		const gate = defineContext("gate")
			.flags({ token })
			.setup(() => "real");
		let setups = 0;
		const wrapper = defineContext("wrapper")
			.use(gate)
			.setup(async ({ ctx }) => {
				setups += 1;
				try {
					return await ctx.gate;
				} catch {
					// Only the flag-phase *rejection* retries after validation; a setup that
					// swallows it memoizes the degraded value for the whole invocation.
					return "degraded";
				}
			});
		const observer = defineExtension("degraded-observer")
			.use(wrapper)
			.preRun(async ({ ctx }) => {
				await defined(bagOf(ctx).wrapper, "the wrapper Context");
			});
		await unwrap(
			run(
				new Crust("cli")
					.provide(gate(), wrapper())
					.extend(observer)
					.action(async ({ ctx }) => {
						expect(await ctx.wrapper).toBe("degraded");
					}),
				[],
				{ flags: { token: "x" } },
			),
		);
		expect(setups).toBe(1);
	});

	it("resolves dependencies across Extension providers regardless of order", async () => {
		expect.assertions(1);
		const base = defineContext("base").setup(() => "base");
		const service = defineContext("service")
			.use(base)
			.setup(async ({ ctx }) => `service:${await ctx.base}`);
		const serviceProvider = defineExtension("service-provider").provide(service());
		const baseProvider = defineExtension("base-provider").provide(base());
		await unwrap(
			run(
				new Crust("cli")
					.extend(serviceProvider, baseProvider)
					.action(async ({ ctx }) => expect(await ctx.service).toBe("service:base")),
				[],
			),
		);
	});

	it("attributes nested preRun flag rejection to the flag-owning Context", async () => {
		const token = defineFlag({ type: "string" });
		const auth = defineContext("auth")
			.flags({ token })
			.setup(({ flags }) => flags.token);
		const service = defineContext("service")
			.use(auth)
			.setup(async ({ ctx }) => await ctx.auth);
		const extension = defineExtension("consumer")
			.use(service)
			.preRun(async (ctx) => {
				await defined(bagOf(ctx.ctx).service, "the service Context");
			});
		const app = new Crust("cli")
			.provide(auth(), service())
			.extend(extension)
			.action(() => {});

		await expect(unwrap(run(app, [], { flags: { token: "secret" } }))).rejects.toMatchObject({
			details: { name: "auth", reason: "flags-before-validation" },
		});
	});

	it("retries flag-validation failures the setup wrapped with a cause", async () => {
		let serviceSetups = 0;
		const token = defineFlag({ type: "string" });
		const auth = defineContext("auth")
			.flags({ token })
			.setup(({ flags }) => flags.token);
		const service = defineContext("service")
			.use(auth)
			.setup(async ({ ctx }) => {
				serviceSetups++;
				try {
					return await ctx.auth;
				} catch (error) {
					throw new Error("auth unavailable", { cause: error });
				}
			});
		const extension = defineExtension("consumer")
			.use(service)
			.preRun(async (ctx) => {
				await defined(bagOf(ctx.ctx).service, "the service Context").catch(() => undefined);
			});
		const app = new Crust("cli")
			.provide(auth(), service())
			.extend(extension)
			.action(async ({ ctx }) => expect(await ctx.service).toBe("secret"));

		await unwrap(run(app, [], { flags: { token: "secret" } }));
		expect(serviceSetups).toBe(2);
	});

	it("rejects with the setup error even when its cause getter throws", async () => {
		const hostile = new Error("setup failed");
		Object.defineProperty(hostile, "cause", {
			get() {
				throw new Error("trap");
			},
		});
		const broken = defineContext("broken").setup(() => {
			throw hostile;
		});
		const app = new Crust("cli").provide(broken()).action(async ({ ctx }) => {
			await ctx.broken;
		});

		await expect(run(app, [])).resolves.toMatchObject({ status: "failed", error: hostile });
	}, 500);

	it("memoizes a replacement error after setup swallows flag rejection", async () => {
		let setups = 0;
		const token = defineFlag({ type: "string" });
		const auth = defineContext("auth")
			.flags({ token })
			.setup(({ flags }) => flags.token);
		const replacement = new Error("replacement");
		const service = defineContext("service")
			.use(auth)
			.setup(async ({ ctx }) => {
				setups++;
				await ctx.auth.catch(() => undefined);
				throw replacement;
			});
		const extension = defineExtension("consumer")
			.use(service)
			.preRun(async (ctx) => {
				await defined(bagOf(ctx.ctx).service, "the service Context").catch(() => undefined);
			});
		const app = new Crust("cli")
			.provide(auth(), service())
			.extend(extension)
			.action(async ({ ctx }) => {
				await expect(ctx.service).rejects.toBe(replacement);
			});

		await unwrap(run(app, [], { flags: { token: "secret" } }));
		expect(setups).toBe(1);
	});

	it("memoizes ordinary setup rejections", async () => {
		expect.assertions(3);
		let setups = 0;
		const failure = new Error("failed");
		const service = defineContext("service").setup(() => {
			setups++;
			throw failure;
		});
		await unwrap(
			run(
				new Crust("cli").provide(service()).action(async ({ ctx }) => {
					await expect(ctx.service).rejects.toBe(failure);
					await expect(ctx.service).rejects.toBe(failure);
				}),
				[],
			),
		);
		expect(setups).toBe(1);
	});

	it("rejects flag-owning Contexts after a handler skips validation", async () => {
		const token = defineFlag({ type: "string" });
		const auth = defineContext("auth")
			.flags({ token })
			.setup(({ flags }) => flags.token);
		const extension = defineExtension("consumer")
			.use(auth)
			.flags({ stop: { type: "boolean" } })
			.handle("stop", () => {})
			.postRun(async (ctx) => {
				await ctx.ctx.auth;
			});
		const app = new Crust("cli")
			.provide(auth())
			.extend(extension)
			.action(() => {});

		await expect(unwrap(run(app, [], { flags: { stop: true } }))).rejects.toMatchObject({
			details: { reason: "flags-before-validation" },
		});
	});
});

function disposableContext<const Name extends string>(name: Name, log: Array<string>) {
	return defineContext(name).setup(() => ({
		name,
		async [Symbol.asyncDispose]() {
			log.push(`dispose:${name}`);
		},
	}));
}

describe("Context disposal", () => {
	it("constructs a Context a failure's report pulls two turns later, before disposal", async () => {
		const db = defineContext("db").setup(() => "opened");
		let pull: (() => Promise<string>) | undefined;
		const pulled = Promise.withResolvers<unknown>();
		const app = new Crust("cli").provide(db()).action(({ ctx }) => {
			pull = () => ctx.db;
			throw new Error("boom");
		});
		const stderr = {
			write() {
				queueMicrotask(() =>
					queueMicrotask(() => {
						pull?.().then(pulled.resolve, pulled.resolve);
					}),
				);
			},
		};

		expect(await execute(app, { argv: [], io: { stdout: { write() {} }, stderr } })).toBe(1);
		expect(await pulled.promise).toBe("opened");
	});

	it("keeps values live through postRun and disposes afterwards", async () => {
		const events: Array<string> = [];
		const resource = defineContext("resource").setup(() => ({
			use() {
				events.push("use");
			},
			[Symbol.dispose]() {
				events.push("dispose");
			},
		}));
		const observer = defineExtension("observer")
			.use(resource)
			.postRun(async (ctx) => {
				(await ctx.ctx.resource).use();
				events.push("postRun");
			});
		const app = new Crust("cli")
			.provide(resource())
			.extend(observer)
			.action(async ({ ctx }) => (await ctx.resource).use());

		await unwrap(run(app, []));
		expect(events).toEqual(["use", "use", "postRun", "dispose"]);
	});

	it("constructs a Context first pulled from postRun after a failed action", async () => {
		const events: Array<string> = [];
		const resource = defineContext("resource").setup(() => ({
			use() {
				events.push("use");
			},
			[Symbol.dispose]() {
				events.push("dispose");
			},
		}));
		const observer = defineExtension("observer")
			.use(resource)
			.postRun(async (ctx) => {
				(await ctx.ctx.resource).use();
			});
		const failure = new Error("action failed");
		const app = new Crust("cli")
			.provide(resource())
			.extend(observer)
			.action(() => {
				throw failure;
			});

		await expect(run(app, [])).resolves.toMatchObject({ status: "failed", error: failure });
		expect(events).toEqual(["use", "dispose"]);
	});

	it("rejects a cleanup callback that pulls a never-constructed Context", async () => {
		let created = 0;
		let closed = 0;
		const log: Array<string> = [];
		const dependent = defineContext("dependent").setup(() => {
			created++;
			return {
				[Symbol.dispose]() {
					closed++;
				},
			};
		});
		const owner = defineContext("owner")
			.use(dependent)
			.setup(({ ctx, defer }) => {
				defer(async () => {
					await ctx.dependent;
				});
				return "owner";
			});
		const sibling = disposableContext("sibling", log);
		const app = new Crust("cli")
			.provide(dependent(), owner(), sibling())
			.action(async ({ ctx }) => {
				await ctx.sibling;
				await ctx.owner;
			});

		await expect(run(app, [])).resolves.toMatchObject({
			status: "failed",
			error: {
				code: "DEFINITION",
				details: { subject: "context", name: "dependent", reason: "context-during-disposal" },
			},
		});
		expect(created).toBe(0);
		expect(closed).toBe(0);
		expect(log).toEqual(["dispose:sibling"]);
	});

	it("lets a cleanup callback read an already-constructed dependency before it is disposed", async () => {
		const log: Array<string> = [];
		const dep = disposableContext("dep", log);
		const owner = defineContext("owner")
			.use(dep)
			.setup(async ({ ctx, defer }) => {
				await ctx.dep;
				defer(async () => {
					log.push(`read:${(await ctx.dep).name}`);
				});
				return "owner";
			});
		await unwrap(
			run(
				new Crust("cli").provide(dep(), owner()).action(async ({ ctx }) => {
					await ctx.owner;
				}),
				[],
			),
		);
		expect(log).toEqual(["read:dep", "dispose:dep"]);
	});

	it("never leaks a Context pulled by a fire-and-forget chain left behind by postRun", async () => {
		let created = 0;
		let closed = 0;
		let rejection: CaughtError;
		const first = defineContext("first").setup(() => "first");
		const second = defineContext("second").setup(() => {
			created++;
			return {
				[Symbol.dispose]() {
					closed++;
				},
			};
		});
		const observer = defineExtension("observer")
			.use(first, second)
			.postRun((ctx) => {
				void ctx.ctx.first
					.then(() => ctx.ctx.second)
					.catch((error: CaughtError) => {
						rejection = error;
					});
			});
		const app = new Crust("cli")
			.provide(first(), second())
			.extend(observer)
			.action(() => {});

		await unwrap(run(app, []));
		await new Promise((resolve) => {
			setTimeout(resolve, 0);
		});
		expect(rejection).toMatchObject({ details: { reason: "context-during-disposal" } });
		expect(created).toBe(closed);
	});

	it("disposes a value once when an alias setup returns it", async () => {
		let disposals = 0;
		const db = defineContext("db").setup(() => ({
			[Symbol.dispose]() {
				disposals++;
			},
		}));
		const alias = defineContext("alias")
			.use(db)
			.setup(async ({ ctx }) => await ctx.db);
		await unwrap(
			run(
				new Crust("cli").provide(db(), alias()).action(async ({ ctx }) => {
					expect(await ctx.alias).toBe(await ctx.db);
				}),
				[],
			),
		);
		expect(disposals).toBe(1);
	});

	it("disposes a shared value decorated with a disposer after first being returned bare", async () => {
		let disposals = 0;
		const shared: MutableDisposable = {};
		const bare = defineContext("bare").setup(() => shared);
		const decorated = defineContext("decorated")
			.use(bare)
			.setup(async ({ ctx }) => {
				const value = await ctx.bare;
				value[Symbol.dispose] = () => {
					disposals++;
				};
				return value;
			});
		await unwrap(
			run(
				new Crust("cli").provide(bare(), decorated()).action(async ({ ctx }) => {
					await ctx.decorated;
				}),
				[],
			),
		);
		expect(disposals).toBe(1);
	});

	it("disposes a slow sibling setup that finishes after a failed invocation", async () => {
		let disposals = 0;
		const fast = defineContext("fast").setup(() => {
			throw new Error("boom");
		});
		const slow = defineContext("slow").setup(async () => {
			await new Promise((resolve) => {
				setTimeout(resolve, 20);
			});
			return {
				[Symbol.dispose]() {
					disposals++;
				},
			};
		});
		const app = new Crust("cli").provide(fast(), slow()).action(async ({ ctx }) => {
			await Promise.all([ctx.fast, ctx.slow]);
		});

		await expect(unwrap(run(app, []))).rejects.toThrow("boom");
		expect(disposals).toBe(1);
	});

	it("disposes in reverse topological order when construction was reordered", async () => {
		const log: Array<string> = [];
		const base = defineContext("base").setup(() => ({
			[Symbol.dispose]() {
				log.push("dispose:base");
			},
		}));
		const derived = defineContext("derived")
			.use(base)
			.setup(async ({ ctx }) => {
				await ctx.base;
				return {
					[Symbol.dispose]() {
						log.push("dispose:derived");
					},
				};
			});

		// derived provided first, but base constructs first — so base disposes last
		await unwrap(
			run(
				new Crust("cli").provide(derived(), base()).action(async ({ ctx }) => {
					await ctx.derived;
					log.push("run");
				}),
				[],
			),
		);

		expect(log).toEqual(["run", "dispose:derived", "dispose:base"]);
	});

	it("disposes constructed dependencies when a dependent setup fails before the action", async () => {
		const events: Array<string> = [];
		const resource = defineContext("resource").setup(() => ({
			[Symbol.dispose]() {
				events.push("disposed");
			},
		}));
		const guard = defineContext("guard")
			.use(resource)
			.setup(async ({ ctx }) => {
				await ctx.resource;
				throw new Error("Unauthenticated");
			});
		const app = new Crust("cli").provide(resource(), guard()).action(async ({ ctx }) => {
			await ctx.guard;
			events.push("handled");
		});

		await expect(unwrap(run(app, []))).rejects.toThrow("Unauthenticated");
		expect(events).toEqual(["disposed"]);
	});
});

describe("Context setup defer()", () => {
	const deferAfterSetupError = {
		code: "DEFINITION",
		message: 'Context "res" cannot register cleanup after its setup has finished.',
		details: { subject: "context", name: "res", reason: "context-defer-after-setup" },
	};

	it("runs multiple defers once each in reverse registration order", async () => {
		const log: Array<string> = [];
		const cleanup = () => {
			log.push("same");
		};
		const res = defineContext("res").setup(({ defer }) => {
			defer(() => {
				log.push("first");
			});
			defer(cleanup);
			defer(cleanup);
			defer(() => {
				log.push("last");
			});
			return "value";
		});
		await unwrap(
			run(
				new Crust("cli").provide(res()).action(async ({ ctx }) => {
					await ctx.res;
				}),
				[],
			),
		);
		expect(log).toEqual(["last", "same", "same", "first"]);
	});

	it("disposes the returned value before that setup's own defers", async () => {
		const log: Array<string> = [];
		const res = defineContext("res").setup(({ defer }) => {
			defer(() => {
				log.push("defer");
			});
			return {
				[Symbol.dispose]() {
					log.push("dispose");
				},
			};
		});
		await unwrap(
			run(
				new Crust("cli").provide(res()).action(async ({ ctx }) => {
					await ctx.res;
				}),
				[],
			),
		);
		expect(log).toEqual(["dispose", "defer"]);
	});

	it("runs defers registered before the setup throws", async () => {
		const log: Array<string> = [];
		const res = defineContext("res").setup(({ defer }) => {
			defer(() => {
				log.push("cleanup");
			});
			throw new Error("setup failed");
		});
		const app = new Crust("cli").provide(res()).action(async ({ ctx }) => {
			await ctx.res;
		});
		await expect(unwrap(run(app, []))).rejects.toThrow("setup failed");
		expect(log).toEqual(["cleanup"]);
	});

	it("rejects defer after the setup resolved", async () => {
		let late: ContextSetup["defer"] | undefined;
		const res = defineContext("res").setup(({ defer }) => {
			late = defer;
			return "value";
		});
		await unwrap(
			run(
				new Crust("cli").provide(res()).action(async ({ ctx }) => {
					await ctx.res;
					expect(() => defined(late, "the defer the setup received")(() => {})).toThrow(
						expect.objectContaining(deferAfterSetupError),
					);
				}),
				[],
			),
		);
		expect(late).toBeDefined();
	});

	it("awaits async defers, runs the rest when one rejects, and chains the errors", async () => {
		const log: Array<string> = [];
		const first = new Error("first failed");
		const second = new Error("second failed");
		const res = defineContext("res").setup(({ defer }) => {
			defer(async () => {
				await Promise.resolve();
				log.push("first");
				throw first;
			});
			defer(async () => {
				// Slower than `first`: if callbacks ran concurrently, `first` would log first.
				await new Promise((resolve) => {
					setTimeout(resolve, 5);
				});
				log.push("second");
				throw second;
			});
			return "value";
		});
		const app = new Crust("cli").provide(res()).action(async ({ ctx }) => {
			await ctx.res;
		});
		// The later-thrown error suppresses the earlier one.
		await expect(run(app, [])).resolves.toMatchObject({
			status: "failed",
			error: { error: first, suppressed: second },
		});
		expect(log).toEqual(["second", "first"]);
	});

	it("keeps the lifecycle defer when injected io carries an extra defer property", async () => {
		const log: Array<string> = [];
		const res = defineContext("res").setup(({ defer }) => {
			defer(() => {
				log.push("cleanup");
			});
			return "value";
		});
		// Structural typing lets a pre-declared io object smuggle extra keys; none reaches a setup.
		const io = {
			stdout: { write() {} },
			stderr: { write() {} },
			defer: () => log.push("hijacked"),
		};
		const app = new Crust("cli").provide(res()).action(async ({ ctx }) => {
			await ctx.res;
		});
		expect(await execute(app, { argv: [], io })).toBe(0);
		expect(log).toEqual(["cleanup"]);
	});

	it("disposes a disposable .of() value on every invocation that pulls it", async () => {
		let disposals = 0;
		const res = defineContext("res").setup(() => ({
			[Symbol.dispose]() {
				disposals++;
			},
		}));
		const provided = res.of({ [Symbol.dispose]: () => disposals++ });
		const unpulled = new Crust("cli").provide(provided).action(async () => {});
		const pulled = new Crust("cli").provide(provided).action(async ({ ctx }) => {
			await ctx.res;
		});

		await unwrap(run(unpulled, []));
		expect(disposals).toBe(0);
		await unwrap(run(pulled, []));
		expect(disposals).toBe(1);
		await unwrap(run(pulled, []));
		expect(disposals).toBe(2);
	});

	it("tears down in registration order when each setup acquires then defers", async () => {
		const log: Array<string> = [];
		const base = defineContext("base").setup(({ defer }) => {
			defer(() => {
				log.push("cleanup:base");
			});
			return "base";
		});
		const derived = defineContext("derived")
			.use(base)
			.setup(async ({ ctx, defer }) => {
				await ctx.base;
				defer(() => {
					log.push("cleanup:derived");
				});
				return "derived";
			});
		// derived provided first, but base registers first, so base cleans up last
		await unwrap(
			run(
				new Crust("cli").provide(derived(), base()).action(async ({ ctx }) => {
					await ctx.derived;
					log.push("run");
				}),
				[],
			),
		);
		expect(log).toEqual(["run", "cleanup:derived", "cleanup:base"]);
	});

	it("tears down in registration order, not topology, when a setup defers before awaiting a dependency", async () => {
		const log: Array<string> = [];
		const base = defineContext("base").setup(({ defer }) => {
			defer(() => {
				log.push("cleanup:base");
			});
			return "base";
		});
		const derived = defineContext("derived")
			.use(base)
			.setup(async ({ ctx, defer }) => {
				defer(() => {
					log.push("cleanup:derived");
				});
				await ctx.base;
				return "derived";
			});
		await unwrap(
			run(
				new Crust("cli").provide(base(), derived()).action(async ({ ctx }) => {
					await ctx.derived;
				}),
				[],
			),
		);
		// derived registered first, so its dependency is torn down before it
		expect(log).toEqual(["cleanup:base", "cleanup:derived"]);
	});

	it("keeps defers from a flags-before-validation attempt and adds the retry's defers", async () => {
		const log: Array<string> = [];
		let attempts = 0;
		const token = defineFlag({ type: "string" });
		const auth = defineContext("auth")
			.flags({ token })
			.setup(({ flags }) => flags.token);
		const service = defineContext("service")
			.use(auth)
			.setup(async ({ ctx, defer }) => {
				const attempt = ++attempts;
				defer(() => {
					log.push(`cleanup:${attempt}`);
				});
				return await ctx.auth;
			});
		const extension = defineExtension("consumer")
			.use(service)
			.preRun(async (ctx) => {
				await defined(bagOf(ctx.ctx).service, "the service Context").catch(() => undefined);
			});
		await unwrap(
			run(
				new Crust("cli")
					.provide(auth(), service())
					.extend(extension)
					.action(async ({ ctx }) => expect(await ctx.service).toBe("secret")),
				[],
				{ flags: { token: "secret" } },
			),
		);
		expect(attempts).toBe(2);
		expect(log).toEqual(["cleanup:2", "cleanup:1"]);
	});
});

describe("inline .command()", () => {
	it("seeds the recipe with call-site Contexts and types the inline action", async () => {
		const auth = defineContext("auth").setup(() => ({ user: "chenxin" }));
		const app = new Crust("cli").provide(auth()).command("whoami", (cmd) =>
			cmd
				.flags({ loud: { type: "boolean" } })
				.args({ name: "suffix", type: "string" })
				.action(async ({ args, flags, ctx }) => {
					type _Suffix = Expect<Equal<typeof args.suffix, string | undefined>>;
					type _Loud = Expect<Equal<typeof flags.loud, boolean | undefined>>;
					const identity = await ctx.auth;
					type _Auth = Expect<Equal<typeof identity, { user: string }>>;
					// @ts-expect-error -- undeclared Contexts are absent from the inline bag
					expect(ctx.missing).toBeUndefined();
					return `${identity.user}${args.suffix ?? ""}`;
				}),
		);

		const outcome = await run(app, ["whoami"], { args: { suffix: "!" } });
		expect(outcome).toMatchObject({ status: "completed", result: "chenxin!" });
	});

	it("nests inline commands in recipes, seeded with the recipe's declared Contexts", async () => {
		const db = defineContext("db").setup(() => "db-value");
		const remote = defineCommand("remote", (cmd) =>
			cmd.use(db).command("branch", (branch) =>
				branch.command("list", (list) =>
					list.action(async ({ ctx }) => {
						const value = await ctx.db;
						type _Db = Expect<Equal<typeof value, string>>;
						// @ts-expect-error -- only Contexts declared up the recipe are visible
						expect(ctx.missing).toBeUndefined();
						return value;
					}),
				),
			),
		);

		const outcome = await run(new Crust("cli").provide(db()).add(remote), [
			"remote",
			"branch",
			"list",
		]);
		type _Result = Expect<Equal<typeof outcome, RunOutcome<string>>>;
		expect(outcome).toMatchObject({ status: "completed", result: "db-value" });
	});

	it("does not see Contexts provided after the .command() call site", async () => {
		const logger = defineContext("logger").setup(() => "logger");
		const app = new Crust("cli")
			.command("early", (cmd) =>
				cmd.action(({ ctx }) => {
					// @ts-expect-error -- .provide() is positional; a later Context never reaches an earlier .command()
					expect(ctx.logger).toBeUndefined();
					// Runtime matches the types: the earlier child path never inherits
					// the later Context, so its bag has no such member.
					return "logger" in ctx;
				}),
			)
			.provide(logger())
			.action(async ({ ctx }) => "logger" in ctx && (await ctx.logger));

		expect(await run(app, ["early"])).toMatchObject({ status: "completed", result: false });
		// The root path itself sees the Context it provided.
		expect(await run(app, [])).toMatchObject({ status: "completed", result: "logger" });
	});

	it("demands the union of branch deps from a conditionally-returned recipe", async () => {
		const a = defineContext("a").setup(() => "a-value");
		const b = defineContext("b").setup(() => "b-value");
		const choose: boolean = false;
		const either = defineCommand("either", (cmd) =>
			choose
				? cmd.use(a).action(async ({ ctx }) => await ctx.a)
				: cmd.use(b).action(async ({ ctx }) => await ctx.b),
		);

		// Supplying both branches' demands composes cleanly.
		new Crust("cli").provide(a(), b()).add(either);

		// Consumption rejects the selected missing demand on first use without running its action.
		const app = new Crust("cli")
			.provide(a())
			// @ts-expect-error -- deliberately supply only the unchosen branch's demand
			.add(either);
		await expect(snapshotApp(app)).rejects.toThrow('No provider for Context "b"');
	});

	it("retains only the demands of the builder a recipe returns", async () => {
		const logger = defineContext("logger").setup(() => "logger");
		const unused = defineContext("unused").setup(() => "unused");
		const command = defineCommand("sub", (cmd) => {
			void cmd.use(unused);
			return cmd.use(logger).action(() => {});
		});
		const outcome = await run(new Crust("cli").provide(logger()).add(command), ["sub"]);
		expect(outcome.status).toBe("completed");
	});
});

describe("checked Context definitions", () => {
	it("snapshots mutable flag definitions per .flags() call without starting setup", () => {
		let setups = 0;
		const flags: Record<string, { type: "string"; aliases: Array<string> }> = {};
		flags.token = { type: "string", aliases: ["t"] };
		const base = defineContext("auth").flags(flags);
		flags.token.aliases.push("mutated");
		const other = { type: "string" as const, aliases: ["t"] };
		flags.other = other;
		// A later call collides with spellings an earlier call snapshotted.
		expect(() => base.flags({ other })).toThrow("collides");
		expect(() => defineContext("auth").flags(flags)).toThrow("collides");
		const auth = base.setup(() => ++setups);
		delete flags.token;
		expect(auth().ownedFlags.token?.aliases).toEqual(["t"]);
		expect(Object.isFrozen(auth().ownedFlags)).toBe(true);
		expect(setups).toBe(0);
		expect(defineContext("empty").setup(() => 1)().name).toBe("empty");
	});

	it("preserves value-only Context replacement but rejects overlapping owned flags", async () => {
		const source = defineContext("source").setup(() => 1);
		const name: string = "source";
		const providers = [defineContext(name).setup(() => 2)()];
		const app = new Crust("replace").provide(source()).provide(...providers);
		await unwrap(
			run(
				app.action(async ({ ctx }) => expect(await ctx.source).toBe(2)),
				[],
			),
		);
		const auth = defineContext("auth")
			.flags({ token: { type: "string", aliases: ["t"] } })
			.setup(() => 1);
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		expect(() => new Crust("same-owner").provide(auth()).provide(auth.of(2))).toThrow("collides");
		const other = defineContext("auth")
			.flags({ other: { type: "string", short: "t" } })
			.setup(() => 2);
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		expect(() => new Crust("same-owner-alias").provide(auth()).provide(other())).toThrow(
			"collides",
		);
	});

	it("consumes privately owned Context data through structural copies", async () => {
		const dep = defineContext("dep").setup(() => 1);
		const real = defineContext("real")
			.use(dep)
			.flags({ token: { type: "string" } })
			.setup(() => 2);
		const altered = {
			...real(),
			use: [],
			setup: () => 99,
			ownedFlags: { fake: { type: "boolean" as const } },
		};
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		expect(() => new Crust("missing").provide(altered)).toThrow("dep");
		const app = new Crust("present")
			.provide(dep())
			.provide(altered)
			.action(async ({ ctx, flags }) => {
				expect(await ctx.real).toBe(2);
				expect(flags.token).toBe("original");
			});
		await unwrap(run(app, [], { flags: { token: "original" } }));
		expect(Object.keys((await snapshotApp(app)).flags)).toEqual(["token"]);
	});
});

describe("Context replacements", () => {
	const config = defineContext("config").setup(() => ({ region: "eu" }));
	const workspace = defineContext("workspace")
		.use(config)
		.setup(async ({ ctx }) => ({ root: `/${(await ctx.config).region}` }));
	const list = defineCommand("list", (cmd) =>
		cmd.use(workspace).action(async ({ ctx }) => (await ctx.workspace).root),
	);

	it("runs a command whose Context is an `.of()` value without the real one's dependencies", async () => {
		const app = new Crust("mono").provide(workspace.of({ root: "/fake" })).add(list);

		expect(await run(app, ["list"])).toMatchObject({ status: "completed", result: "/fake" });
	});

	it("replaces a Context for one invocation with the provide option", async () => {
		const app = new Crust("mono").provide(config(), workspace()).add(list);
		const hooked: Array<unknown> = [];
		const observer = defineExtension("observer")
			.use(workspace)
			.preRun(async ({ ctx }) => void hooked.push(await ctx.workspace));

		expect(
			await run(app, ["list"], {}, { provide: [workspace.of({ root: "/double" })] }),
		).toMatchObject({ status: "completed", result: "/double" });
		expect(await run(app, ["list"])).toMatchObject({ status: "completed", result: "/eu" });
		await execute(app.extend(observer), {
			argv: ["list"],
			io: { stdout: { write() {} } },
			provide: [workspace.of({ root: "/hooked" })],
		});
		expect(hooked).toEqual([{ root: "/hooked" }]);
	});

	it("rejects a replacement of another factory that owns other flags", async () => {
		const text = defineContext("a")
			.flags({ value: { type: "string", default: "s" } })
			.setup(({ flags }) => flags.value.length);
		// Same name and value type; its setup would get the string parsed for `text`'s flag.
		const number = defineContext("a")
			.flags({ value: { type: "number", default: 7 } })
			.setup(({ flags }) => flags.value);
		const app = new Crust("cli")
			.provide(text())
			.command("read", (cmd) => cmd.use(text).action(async ({ ctx }) => await ctx.a));

		await expect(unwrap(run(app, ["read"], {}, { provide: [number()] }))).rejects.toThrow(
			'Context "a" given to the provide option does not own the same flags',
		);
		// `crust build` never sees a `provide` option, so a built CLI checks it too.
		vi.stubGlobal("__CRUST_BUILT__", true);
		await expect(unwrap(run(app, ["read"], {}, { provide: [number()] }))).rejects.toThrow(
			'Context "a" given to the provide option does not own the same flags',
		);
		vi.unstubAllGlobals();
		expect(await run(app, ["read"], {}, { provide: [text.of(99)] })).toMatchObject({
			status: "completed",
			result: 99,
		});
		// A key holding `undefined` is an absent key, as when a value that may be unset is passed on.
		const forwarded = defineContext("a")
			.flags({ value: { type: "string", default: "s", env: undefined } })
			.setup(({ flags }) => flags.value.length + 1);
		expect(await run(app, ["read"], {}, { provide: [forwarded()] })).toMatchObject({
			status: "completed",
			result: 2,
		});
		// A `NaN` default is the same definition as itself, though no equal of itself.
		const unset = defineContext("n")
			.flags({ limit: { type: "number", default: Number.NaN } })
			.setup(({ flags }) => flags.limit);
		const counting = new Crust("cli")
			.provide(unset())
			.command("count", (cmd) => cmd.use(unset).action(async ({ ctx }) => await ctx.n));
		expect(await run(counting, ["count"], {}, { provide: [unset.of(1)] })).toMatchObject({
			status: "completed",
			result: 1,
		});
	});

	it("replaces a Context a command or an Extension provides, and ignores a name nothing provides", async () => {
		const local = defineContext("local").setup(() => "real");
		const shared = defineContext("shared").setup(() => "real");
		const unused = defineContext("unused").setup(() => "real");
		const app = new Crust("mono")
			.extend(defineExtension("sharing").provide(shared()))
			.command("work", (cmd) =>
				cmd
					.provide(local())
					.use(shared)
					.action(async ({ ctx }) => [await ctx.local, await ctx.shared]),
			);

		expect(
			await run(app, ["work"], {}, { provide: [local.of("double"), shared.of("double")] }),
		).toMatchObject({ status: "completed", result: ["double", "double"] });
		expect(await run(app, ["work"], {}, { provide: [unused.of("double")] })).toMatchObject({
			status: "completed",
			result: ["real", "real"],
		});
	});
});
