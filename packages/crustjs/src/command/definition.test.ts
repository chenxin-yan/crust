import { describe, expect, it } from "vite-plus/test";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { defined, unwrap } from "../../tests/helpers.ts";
import { defineContext } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import { defineFlag } from "../api/flags.ts";
import { CrustError } from "../errors.ts";
import { Crust, defineCommand } from "./crust.ts";
import type { AnyCrust, CommandDefinitionBuilder } from "./crust.ts";
import { execute } from "./execute-invocation.ts";
import { snapshot as snapshotApp } from "./invocation.ts";
import { run, at } from "./run-invocation.ts";

// Explicit reads: a deep matcher would walk, and build, every sibling's body.
const parentOfNotFound = (error: unknown) => {
	if (!(error instanceof CrustError) || !error.is("COMMAND_NOT_FOUND")) {
		throw error;
	}
	expect(error.details.input).toBe("typo");
	expect(error.details.available).toEqual(["good", "bad"]);
	return error.details.parentCommand;
};

const namedCommand = (name: string) => defineCommand(name, (c) => c.action(() => name));

describe("command definitions", () => {
	it("stays inert until first use and materializes once per addition", async () => {
		let configured = 0;
		const definition = defineCommand("build", (command) => {
			configured++;
			return command.flags({ output: { type: "string" } });
		});

		expect(configured).toBe(0);
		const app = new Crust("cli").add(definition, definition.as("compile"));

		expect(configured).toBe(0);
		const snapshot = await snapshotApp(app);
		expect(configured).toBe(2);
		await snapshotApp(app);
		expect(configured).toBe(2);
		expect(snapshot.subCommands.build?.meta.name).toBe("build");
		expect(snapshot.subCommands.compile?.meta.name).toBe("compile");
	});

	it("adds an .as() copy without the original's aliases", async () => {
		const ls = defineCommand("ls", { aliases: ["l"] }, (command) => command.action(() => "ls"));
		const app = new Crust("cli").add(ls, ls.as("ps"));

		const snapshot = await snapshotApp(app);
		expect(snapshot.subCommands.ls?.meta.aliases).toEqual(["l"]);
		expect(snapshot.subCommands.ps?.meta).not.toHaveProperty("aliases");
		expect(await run(app, ["l"])).toMatchObject({ status: "completed", result: "ls" });
		type _psHasNoAliases = Expect<Equal<keyof (typeof app)["_types"]["tree"], "ls" | "l" | "ps">>;
	});

	it("rejects a later batch recipe returning an earlier recipe's fluent builder", async () => {
		const events: Array<string> = [];
		let retained: CommandDefinitionBuilder<{ "from-first": { type: "boolean" } }, []> | undefined;
		const receiver = new Crust("cli").add(defineCommand("existing", (command) => command));
		const first = defineCommand("first", (command) => {
			events.push("first");
			retained = command.flags({ "from-first": { type: "boolean" } }).action(() => {});
			return retained;
		});
		const second = defineCommand("second", () => {
			events.push("second");
			if (!retained) {
				throw new Error("first recipe has not run");
			}
			return retained;
		});
		const later = defineCommand("later", (command) => {
			events.push("later");
			return command;
		});

		const app = receiver.add(first, second, later);
		expect(events).toEqual([]);
		await expect(snapshotApp(app)).rejects.toMatchObject({
			code: "DEFINITION",
			message: 'Command "second" definition must return the same command builder it received',
			details: { subject: "command", name: "second", reason: "foreign-command-builder" },
		});
		expect(events).toEqual(["first", "second"]);
		expect(Object.keys((await snapshotApp(receiver)).subCommands)).toEqual(["existing"]);
	});

	it("parses Context-owned flags only in definitions that use the Context", async () => {
		const calls: Array<string> = [];
		const apiKey = defineFlag({ type: "string" });
		const auth = defineContext("auth")
			.flags({ "api-key": apiKey })
			.setup(({ flags }) => ({
				apiKey: flags["api-key"],
			}));
		const before = defineCommand("before", (command) => command.action(() => {}));
		const after = defineCommand("after", (command) =>
			command.use(auth).action(async ({ ctx }) => {
				calls.push(String((await ctx.auth).apiKey));
			}),
		);
		const outer = defineCommand("outer", (command) =>
			command.add(before).provide(auth()).add(after),
		);
		const app = new Crust("cli").add(outer);

		await expect(
			// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
			unwrap(run(app, ["outer", "before"], { flags: { "api-key": "secret" } })),
		).rejects.toThrow(/Unknown flag/);
		await unwrap(run(app, ["outer", "after"], { flags: { "api-key": "secret" } }));
		expect(calls).toEqual(["secret"]);
	});

	it("accepts multiple factories in one variadic .use() call", async () => {
		const calls: Array<string> = [];
		const logging = defineContext("logging").setup(() => ({ verbose: true }));
		const db = defineContext("db").setup(() => "database");
		const status = defineCommand("status", (command) =>
			command.use(db, logging).action(async ({ ctx }) => {
				const database = await ctx.db;
				type _Db = Expect<Equal<typeof database, string>>;
				calls.push(`${database}:${String((await ctx.logging).verbose)}`);
			}),
		);
		const app = new Crust("cli").provide(logging(), db()).add(status);

		await unwrap(run(app, ["status"]));

		expect(calls).toEqual(["database:true"]);
	});

	it("rejects a recipe-provided Context flag colliding with a used Context's flag", async () => {
		const db = defineContext("db")
			.flags({ conn: { type: "string" } })
			.setup(() => ({}));
		const cache = defineContext("cache")
			.flags({ conn: { type: "number" } })
			.setup(() => ({}));
		const sub = defineCommand("sub", (cmd) => cmd.use(db).provide(cache()));
		const app = new Crust("cli").provide(db()).add(sub);
		await expect(snapshotApp(app)).rejects.toThrow(
			'Flag "conn" of Context "cache" collides with existing flag "conn" of Context "db" on command "sub"',
		);
		// Written before `.provide()`, a command's own flag is named as the command's.
		expect(() => new Crust("cli").flags({ conn: { type: "string" } }).provide(cache())).toThrow(
			'Flag "conn" of Context "cache" collides with existing flag "conn" on command "cli"',
		);
		// Two Contexts in one call: the message names the first.
		expect(() => new Crust("cli").provide(db(), cache())).toThrow(
			'Flag "conn" of Context "cache" collides with existing flag "conn" of Context "db" on command "cli"',
		);
		const both = defineCommand("sub", (cmd) => cmd.use(db, cache));
		// @ts-expect-error -- nothing provides db or cache: providing both would collide first
		await expect(snapshotApp(new Crust("cli").add(both))).rejects.toThrow(
			'Flag "conn" of Context "cache" collides with existing flag "conn" of Context "db" on command "sub"',
		);
		// Without `.use(db)`, the recipe does not parse db's flags, so nothing collides.
		const free = defineCommand("sub", (cmd) => cmd.provide(cache()));
		await expect(snapshotApp(new Crust("cli").provide(db()).add(free))).resolves.toBeDefined();
	});

	it("names the exclusive group of a member a later flag collides with", () => {
		const scope = {
			type: "exclusive",
			flags: { all: { type: "boolean", short: "a" } },
		} as const;
		expect(() => new Crust("cli").flags({ scope }).flags({ all: { type: "boolean" } })).toThrow(
			'Flag "all" collides with existing flag "all" of exclusive group "scope" on command "cli"',
		);
		const modes = defineContext("modes")
			.flags({ scope })
			.setup(() => ({}));
		expect(() =>
			new Crust("cli").provide(modes()).flags({ any: { type: "boolean", short: "a" } }),
		).toThrow(
			'Flag "any" collides with existing flag "all" of exclusive group "scope" of Context "modes" on command "cli"',
		);
	});

	it.each(["first", "existing"])(
		"checks a batch duplicate of %s before any recipe runs and stops registration",
		async (name: string) => {
			const events: Array<string> = [];
			const receiver = new Crust("cli").add(defineCommand("existing", (command) => command));
			const first = defineCommand("first", (command) => {
				events.push("first");
				return command;
			});
			const duplicate = defineCommand(name, (command) => {
				events.push("duplicate");
				return command;
			});
			const later = defineCommand("later", (command) => {
				events.push("later");
				return command;
			});

			expect(() => receiver.add(first, duplicate, later)).toThrow(
				expect.objectContaining({
					code: "DEFINITION",
					message: `Command name "${name}" is already registered on this command`,
					details: { subject: "command", name, reason: "command-collision" },
				}),
			);
			expect(events).toEqual([]);
			expect(Object.keys((await snapshotApp(receiver)).subCommands)).toEqual(["existing"]);
		},
	);

	it.each([
		["z", ["first"]],
		["f", []],
		["z", ["e"]],
		["e", []],
	])(
		"rejects batch name %s with aliases %j colliding with an existing or earlier spelling",
		(name: string, aliases: Array<string>) => {
			const receiver = new Crust("cli").add(
				defineCommand("existing", { aliases: ["e"] }, (command) => command),
			);
			const first = defineCommand("first", { aliases: ["f"] }, (command) => command);
			const duplicate = defineCommand(name, { aliases }, (command) => command);

			expect(() => receiver.add(first, duplicate)).toThrow(
				expect.objectContaining({
					message: `Command name "${name}" is already registered on this command`,
					details: { subject: "command", name, reason: "command-collision" },
				}),
			);
		},
	);

	it("runs only the routed command's recipe, so a broken sibling fails only when used", async () => {
		const configured: Array<string> = [];
		const good = defineCommand("good", (command) => {
			configured.push("good");
			return command.action(() => "ok");
		});
		const failure = new Error("broken recipe");
		const bad = defineCommand("bad", () => {
			configured.push("bad");
			throw failure;
		});
		const app = new Crust("cli").add(good, bad);

		expect(await unwrap(run(app, ["good"]))).toMatchObject({ status: "completed", result: "ok" });
		expect(configured).toEqual(["good"]);
		expect(await run(app, ["bad"])).toMatchObject({ status: "failed", error: failure });
		await expect(snapshotApp(app)).rejects.toBe(failure);
		expect(await unwrap(run(app, ["good"]))).toMatchObject({ status: "completed", result: "ok" });
		expect(configured).toEqual(["good", "bad", "bad"]);
	});

	it("reports an unknown command without building its siblings, even a broken one", async () => {
		const configured: Array<string> = [];
		const failure = new Error("broken recipe");
		const app = new Crust("cli").add(
			defineCommand("good", { description: "Good", aliases: ["g"] }, (command) => {
				configured.push("good");
				return command.flags({ force: { type: "boolean" } }).action(() => "ok");
			}),
			defineCommand("bad", () => {
				configured.push("bad");
				throw failure;
			}),
			defineCommand("hidden", { hidden: true }, (command) => command),
		);

		// The types offer the paths the app has; the erased app takes any.
		const erased: AnyCrust = app;
		const outcome = await run(erased, ["typo"]);
		if (outcome.status !== "failed") {
			throw new Error("expected a failure");
		}
		const parentCommand = parentOfNotFound(outcome.error);
		let thrown: unknown;
		try {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a path the types reject, to read the error `at()` throws for an unknown command
			at(app, ["typo"] as never);
		} catch (error) {
			thrown = error;
		}
		parentOfNotFound(thrown);
		expect(configured).toEqual([]);
		// Nor does printing the error: the snapshot is not among its details' own keys.
		expect(JSON.stringify(outcome.error)).not.toContain("subCommands");
		expect(configured).toEqual([]);

		// Child metadata is static, so reading it does not run the recipe; the body does.
		const good = defined(parentCommand.subCommands.good, "the good command");
		expect(good.meta).toMatchObject({ name: "good", description: "Good", aliases: ["g"] });
		expect(configured).toEqual([]);
		expect(Object.keys(good.flags)).toEqual(["force"]);
		expect(configured).toEqual(["good"]);
	});

	it("keeps nested siblings deferred through recipe cloning and alias routing", async () => {
		const configured: Array<string> = [];
		const failure = new Error("broken nested recipe");
		const app = new Crust("cli").command("group", (command) =>
			command.add(
				defineCommand("good", { aliases: ["g"] }, (child) => {
					configured.push("good");
					return child.action(() => "ok");
				}),
				defineCommand("bad", () => {
					configured.push("bad");
					throw failure;
				}),
			),
		);

		expect(await unwrap(run(app, ["group", "g"]))).toMatchObject({ result: "ok" });
		expect(configured).toEqual(["good"]);
		expect(await run(app, ["group", "bad"])).toMatchObject({ status: "failed", error: failure });
		await expect(snapshotApp(app)).rejects.toBe(failure);
	});

	it("keeps recipes deferred through extension provider replacement and descendant shadowing", async () => {
		const configured: Array<string> = [];
		const context = defineContext("value").setup((_, value: string) => value);
		const options = defineContext("options")
			.flags({ value: { type: "string" } })
			.setup(({ flags }) => flags.value);
		const group = defineCommand("group", (command) => {
			configured.push("group");
			return command
				.use(context, options)
				.command("inherited", (child) => {
					configured.push("inherited");
					return child
						.use(context, options)
						.action(async ({ ctx }) => `${await ctx.value}:${await ctx.options}`);
				})
				.command("shadowed", (child) => {
					configured.push("shadowed");
					return child
						.provide(context("local"))
						.use(options)
						.action(async ({ ctx }) => `${await ctx.value}:${await ctx.options}`);
				})
				.command("bad", () => {
					configured.push("bad");
					throw new Error("broken recipe");
				});
		});
		const providers = [context("old")];
		const base = new Crust("cli")
			.provide(...providers)
			.provide(options())
			.add(group);
		const app = base.extend(defineExtension("provider").provide(context("new")));

		expect(configured).toEqual([]);
		expect(
			await unwrap(run(app, ["group", "inherited"], { flags: { value: "flag" } })),
		).toMatchObject({
			result: "new:flag",
		});
		expect(configured).toEqual(["group", "inherited"]);
		expect(
			await unwrap(run(app, ["group", "shadowed"], { flags: { value: "flag" } })),
		).toMatchObject({
			result: "local:flag",
		});
		expect(configured).toEqual(["group", "inherited", "shadowed"]);
		// `base` has a different provider, so its recipes run again, against that one.
		expect(
			await unwrap(run(base, ["group", "inherited"], { flags: { value: "flag" } })),
		).toMatchObject({
			result: "old:flag",
		});
		expect(configured).toEqual(["group", "inherited", "shadowed", "group", "inherited"]);
		await expect(snapshotApp(app)).rejects.toThrow("broken recipe");
	});

	it("runs root recipes once across apps that share the final Extension list", async () => {
		let configured = 0;
		const value = defineContext("value").setup(() => "extension");
		const app = new Crust("cli").extend(defineExtension("provider").provide(value())).add(
			defineCommand("child", (command) => {
				configured++;
				return command.use(value).action(async ({ ctx }) => await ctx.value);
			}),
		);
		const derived = app.flags({ verbose: { type: "boolean" } });

		expect(await unwrap(run(app, ["child"]))).toMatchObject({ result: "extension" });
		expect(await unwrap(run(derived, ["child"]))).toMatchObject({ result: "extension" });
		await snapshotApp(derived);
		expect(configured).toBe(1);
	});

	it("defers unused Extension command recipes", async () => {
		const configured: Array<string> = [];
		const app = new Crust("cli").extend(
			defineExtension("first").add(
				defineCommand("bad", () => {
					configured.push("bad");
					throw new Error("broken Extension recipe");
				}),
			),
			defineExtension("last").add(
				defineCommand("good", { aliases: ["g"] }, (command) => {
					configured.push("good");
					return command.action(() => "ok");
				}),
			),
		);

		expect(configured).toEqual([]);
		expect(await execute(app, { argv: ["g"] })).toBe(0);
		expect(await execute(app, { argv: ["good"] })).toBe(0);
		expect(configured).toEqual(["good"]);
		await expect(snapshotApp(app)).rejects.toThrow("broken Extension recipe");
	});

	it("projects rootCommand children on read, sharing the routed command's snapshot", async () => {
		const configured: Array<string> = [];
		const command = (name: string) =>
			defineCommand(name, (c) => {
				configured.push(name);
				// Read the context lazily: destructuring would project rootCommand up front.
				return c.action((context) => {
					const before = [...configured];
					const same = context.rootCommand.subCommands[name] === context.command;
					const afterRead = [...configured];
					const listed = Object.keys(context.rootCommand.subCommands);
					const afterKeys = [...configured];
					// Listing reads static metadata only; a child's body builds it.
					const names = Object.values(context.rootCommand.subCommands).map(
						(child) => child.meta.name,
					);
					const afterWalk = [...configured];
					const flags = Object.values(context.rootCommand.subCommands).map((child) => child.flags);
					return {
						before,
						same,
						afterRead,
						listed,
						afterKeys,
						names,
						afterWalk,
						flags,
						afterBodies: [...configured],
					};
				});
			});
		const app = new Crust("cli").add(command("a"), command("b"), command("c"));

		expect(await unwrap(run(app, ["b"]))).toMatchObject({
			status: "completed",
			result: {
				before: ["b"],
				same: true,
				afterRead: ["b"],
				listed: ["a", "b", "c"],
				afterKeys: ["b"],
				names: ["a", "b", "c"],
				afterWalk: ["b"],
				flags: [{}, {}, {}],
				afterBodies: ["b", "a", "c"],
			},
		});
	});

	it("keeps chained .add() branches from a shared builder independent", async () => {
		const base = new Crust("cli").add(namedCommand("a"));
		const left = base.add(namedCommand("b"));
		// `left` took over base's sibling index; `right` must not inherit "b" from it.
		const right = base.add(namedCommand("c")).add(namedCommand("b"));

		expect(Object.keys((await snapshotApp(left)).subCommands)).toEqual(["a", "b"]);
		expect(Object.keys((await snapshotApp(right)).subCommands)).toEqual(["a", "c", "b"]);
		expect(Object.keys((await snapshotApp(base)).subCommands)).toEqual(["a"]);
		expect(() => left.add(namedCommand("b"))).toThrow('Command name "b" is already registered');
		expect(() => right.add(namedCommand("c"))).toThrow('Command name "c" is already registered');
		expect(await unwrap(run(right, ["c"]))).toMatchObject({ status: "completed", result: "c" });
	});

	it("adds multiple definitions in argument order without mutating retained builders", async () => {
		const configured: Array<string> = [];
		const ran: Array<string> = [];
		const build = defineCommand("build", (command) => {
			configured.push("build");
			return command.action(() => {
				ran.push("build");
			});
		});
		const publish = defineCommand("publish", (command) => {
			configured.push("publish");
			return command.action(() => {
				ran.push("publish");
			});
		});
		const receiver = new Crust("cli").add(defineCommand("existing", (command) => command));
		const app = receiver.add(build, publish);

		expect(configured).toEqual([]);
		expect(Object.keys((await snapshotApp(receiver)).subCommands)).toEqual(["existing"]);
		expect(Object.keys((await snapshotApp(app)).subCommands)).toEqual([
			"existing",
			"build",
			"publish",
		]);
		expect(configured).toEqual(["build", "publish"]);

		await unwrap(run(app, ["build"]));
		await unwrap(run(app, ["publish"]));

		expect(ran).toEqual(["build", "publish"]);
		expect(configured).toEqual(["build", "publish"]);
	});
});
