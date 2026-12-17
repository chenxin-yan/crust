import { describe, expect, it } from "vite-plus/test";

import { lineSink, unwrap } from "../../tests/helpers.ts";
import { Crust, defineCommand } from "../command/crust.ts";
import type { AnyCrust } from "../command/crust.ts";
import { execute } from "../command/execute-invocation.ts";
import { snapshot as snapshotApp } from "../command/invocation.ts";
import { run } from "../command/run-invocation.ts";
import { defineContext } from "./context.ts";
import type { AnyContextInstance } from "./context.ts";
import { defineExtension } from "./extension.ts";
import type { Extension } from "./extension.ts";

describe("checked Extension attachment", () => {
	it("checks delayed command demands when the recipe is consumed", async () => {
		let calls = 0;
		const db = defineContext("db").setup(() => {
			calls++;
			return "db";
		});
		const command = defineCommand("child", (c) => c.use(db).action(() => 1));
		const extension = defineExtension("commands").add(command);
		const registrations = [extension];
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		const app = new Crust("app").extend(...registrations);
		await expect(snapshotApp(app)).rejects.toThrow("No provider for Context");
		expect(calls).toBe(0);
	});
	it("consumes the immutable defining Extension rather than overwritten spread fields", async () => {
		const extension = defineExtension("original").add(
			defineCommand("child", (c) => c.action(() => 42)),
		);
		const copy = { ...extension, id: "forged" } as const;
		const app = new Crust("app").extend(copy, defineExtension("forged"));
		expect(await run(app, ["child"])).toMatchObject({ status: "completed", result: 42 });
		// @ts-expect-error -- the copy still registers "original"
		expect(() => app.extend(defineExtension("original"))).toThrow(
			'Extension id "original" is already registered',
		);
	});
});

it("keeps compatible hook providers and unrelated descendant replacements lazy", async () => {
	let calls = 0;
	const text = defineContext("db").setup(() => {
		calls++;
		return "root";
	});
	const compatible = defineCommand("child", (c) => c.provide(text.of("child")).action(() => 42));
	const seen: Array<string> = [];
	const hook = defineExtension("hook")
		.use(text)
		.preRun(async ({ ctx }) => {
			seen.push((await ctx.db).toUpperCase());
		});
	const app = new Crust("app").provide(text()).add(compatible).extend(hook);
	expect(calls).toBe(0);
	expect(await run(app, ["child"])).toMatchObject({ status: "completed", result: 42 });
	expect(seen).toEqual(["CHILD"]);
	expect(calls).toBe(0);
	const unrelated = defineCommand("other", (c) =>
		c.provide(defineContext("db").setup(() => 7)()).action(async ({ ctx }) => await ctx.db),
	);
	const command = defineCommand("consumer", (c) => c.use(text));
	const noHook = defineExtension("commands").add(command);
	expect(
		await run(new Crust("app").provide(text()).extend(noHook).add(unrelated), ["other"]),
	).toMatchObject({ status: "completed", result: 7 });
});

it("checks pending Extension flag relations at preparation", async () => {
	const ext = defineExtension("pending").flags({
		token: {
			type: "string",
		},
	});
	const root = new Crust("app").extend(ext);
	const withFlag = root.flags({ token: { type: "number" } });
	await expect(snapshotApp(withFlag)).rejects.toThrow("collides");
	const owner = defineContext("owner")
		.flags({ token: { type: "number" } })
		.setup(() => 1);
	const withProvider = root.provide(owner());
	await expect(snapshotApp(withProvider)).rejects.toThrow("collides");
});

it("opaque synchronous parser payloads retain identity without then or prototype probing", async () => {
	const value = new Proxy(
		{
			value: 42,
			// oxlint-disable-next-line unicorn/no-thenable -- hostile payload fixture proves no generic thenable probing.
			get then() {
				throw new Error("unnecessary then inspection");
			},
		},
		{
			getPrototypeOf() {
				throw new Error("unnecessary Promise inspection");
			},
		},
	);
	const app = new Crust("app")
		.flags({ value: { type: "string", parse: () => value } })
		// Nest the payload to avoid ordinary async return-value thenable assimilation.
		.action(({ flags }) => ({ value: flags.value }));
	const outcome = await run(app, [], { flags: { value: "input" } });
	expect(outcome.status).toBe("completed");
	if (outcome.status !== "completed") {
		throw new Error(`Expected a completed run, got ${outcome.status}`);
	}
	expect(outcome.result.value).toBe(value);
});

const commandCollision = (name: string) => ({
	code: "DEFINITION",
	details: { subject: "command", name, reason: "command-collision" },
});

const expectCollision = async (app: AnyCrust, name: string) => {
	await expect(snapshotApp(app)).rejects.toThrow(expect.objectContaining(commandCollision(name)));
	expect(await run(app, ["deploy"])).toMatchObject({
		status: "failed",
		error: expect.objectContaining(commandCollision(name)),
	});
	const stderr: Array<string> = [];
	const originalExitCode = process.exitCode;
	try {
		const io = { stdout: { write() {} }, stderr: lineSink(stderr) };
		expect(await execute(app, { argv: ["deploy"], io })).toBe(1);
	} finally {
		process.exitCode = originalExitCode ?? 0;
	}
	expect(stderr.join("\n")).toContain("collides with an existing command");
};

it("rejects dynamically named Extension commands that collide with another root command at preparation", async () => {
	let configured = 0;
	// A factory with a caller-chosen name, like `skills({ commandName })`.
	const contribute = (id: string, name: string, aliases: Array<string> = []) =>
		defineExtension(id).add(
			defineCommand(name, { aliases }, (c) => {
				configured++;
				return c.action(() => "extension");
			}),
		);
	const deploy = defineCommand("deploy", { aliases: ["d"] }, (c) => {
		configured++;
		return c.action(() => "app");
	});
	await expectCollision(
		new Crust("app").add(deploy).extend(contribute("name", "deploy")),
		"deploy",
	);
	await expectCollision(new Crust("app").add(deploy).extend(contribute("onto-alias", "d")), "d");
	await expectCollision(
		new Crust("app").add(deploy).extend(contribute("alias", "ship", ["deploy"])),
		"ship",
	);
	// Added after `.extend()`.
	await expectCollision(
		new Crust("app").extend(contribute("before-add", "deploy")).add(deploy),
		"deploy",
	);
	// Two Extensions with different ids.
	await expectCollision(
		new Crust("app").extend(contribute("first", "lint")).extend(contribute("second", "lint")),
		"lint",
	);
	expect(configured).toBe(0);
});

it("rejects a duplicate at .extend() without removing flags an action relies on", async () => {
	const format = defineExtension("out").flags({ fmt: { type: "string", default: "text" } });
	const app = new Crust("app").extend(format).action(({ flags }) => flags.fmt.toUpperCase());
	const dynamic: Extension = defineExtension("out");
	expect(() => app.extend(dynamic)).toThrow(
		expect.objectContaining({
			code: "DEFINITION",
			details: { subject: "extension", name: "out", reason: "duplicate-id" },
		}),
	);
	expect(await run(app, [])).toMatchObject({ status: "completed", result: "TEXT" });
});

it("owns the checked parser function instead of rereading the mutable author object", async () => {
	const definition = { type: "string" as const, parse: () => 1 };
	const app = new Crust("app").flags({ value: definition }).action(({ flags }) => flags.value);
	definition.parse = () => 2;
	expect(await run(app, [], { flags: { value: "input" } })).toMatchObject({
		status: "completed",
		result: 1,
	});
});

it("checks Extension flag relations before trusted reuse, including each factory result", () => {
	const owner = defineContext("owner")
		.flags({ token: { type: "string", short: "t" } })
		.setup(() => 1);
	const peer = defineContext("peer")
		.flags({ other: { type: "boolean", short: "t" } })
		.setup(() => 2);
	// Widened names opt out of the static relation, leaving the consuming check.
	const flags: Record<string, { type: "boolean" }> = {};
	flags.token = { type: "boolean" };
	const provided = [owner()];
	expect(() =>
		defineExtension("direct")
			.flags(flags)
			.provide(...provided),
	).toThrow("collides");
	const factory = defineExtension("factory").factory((extension) =>
		extension.flags(flags).provide(...provided),
	);
	expect(() => factory()).toThrow("collides");
	expect(() => defineExtension("peers").provide(owner(), peer())).toThrow("collides");
});

it("keeps same-name Context replacement order inside checked Extensions", async () => {
	const old = defineContext("owner")
		.flags({ old: { type: "string" } })
		.setup(() => "old");
	const current = defineContext("owner")
		.flags({ current: { type: "string" } })
		.setup(() => "current");
	const ext = defineExtension("replacement").provide(old(), current());
	const app = new Crust("app").extend(ext).action(({ ctx }) => ctx.owner);
	expect(await run(app, [], {})).toMatchObject({ status: "completed", result: "current" });
	const emptyOld = defineContext("empty").setup(() => "old");
	const emptyNew = defineContext("empty").setup(() => "new");
	const empty = defineExtension("empty-replacement").provide(emptyOld(), emptyNew());
	expect(
		await run(
			new Crust("app").extend(empty).action(({ ctx }) => ctx.empty),
			[],
			{},
		),
	).toMatchObject({ status: "completed", result: "new" });
	expect(() => defineExtension("repeated-owned").provide(old(), old())).toThrow("collides");
});

it("keeps root providers' flags off contributed commands that do not use them", async () => {
	let recipes = 0;
	let setups = 0;
	const owner = defineContext("owner")
		.flags({ token: { type: "string" } })
		.setup(() => {
			setups++;
			return 1;
		});
	const child = defineCommand("child", (c) => {
		recipes++;
		return c.flags({ token: { type: "number" } });
	});
	const ext = defineExtension("pending-commands").add(defineCommand("parent", (c) => c.add(child)));
	const widened: AnyContextInstance = owner();
	const app = new Crust("app").extend(ext).provide(widened);
	expect(recipes).toBe(0);
	const snapshot = await snapshotApp(app);
	expect(snapshot.flags.token?.type).toBe("string");
	expect(snapshot.subCommands.parent?.subCommands.child?.flags.token?.type).toBe("number");
	expect(setups).toBe(0);
});

it("checked Extensions validate earlier pending commands against new flags and provider flags lazily", async () => {
	for (const source of ["flags", "provider"] as const) {
		let recipes = 0;
		let setups = 0;
		const owner = defineContext("owner")
			.flags({ token: { type: "string" } })
			.setup(() => {
				setups++;
				return 1;
			});
		const child = defineCommand("child", (c) => {
			recipes++;
			return c.flags({ token: { type: "boolean" } });
		});
		const pending = defineExtension("pending").add(defineCommand("parent", (c) => c.add(child)));
		// A provided Context reaches every command only when the Extension's hooks use it.
		const addition =
			source === "flags"
				? defineExtension("addition").globalFlags({ token: { type: "string" } })
				: defineExtension("addition").use(owner).provide(owner());
		const root = new Crust("app").extend(pending);
		const app = root.extend(addition);
		expect(recipes).toBe(0);
		expect(setups).toBe(0);
		await expect(snapshotApp(app)).rejects.toThrow("collides");
		expect(recipes).toBe(1);
		expect(setups).toBe(0);
		await expect(snapshotApp(root)).resolves.toBeDefined();
		// The flags of Contexts hooks use are checked at runtime only, so this union type-checks.
		await expect(snapshotApp(new Crust("app").extend(addition).extend(pending))).rejects.toThrow(
			"collides",
		);
	}
});

it("checked inputs validate open provider flags only where they are parsed", async () => {
	const owner = defineContext("owner")
		.flags({ token: { type: "string", required: true } })
		.setup(() => 1);
	const providers = [owner()];
	const child = defineCommand("child", (c) =>
		c.add(defineCommand("leaf", (leaf) => leaf.action(() => "leaf"))),
	);
	const inherited = new Crust("app").provide(...providers).add(child);
	await expect(unwrap(run(inherited, [], {}))).rejects.toThrow("Missing required flag");
	expect(await run(inherited, ["child", "leaf"], {})).toMatchObject({
		status: "completed",
		result: "leaf",
	});
	expect(
		await run(new Crust("app").add(child).provide(...providers), ["child", "leaf"]),
	).toMatchObject({ status: "completed", result: "leaf" });
	const appsWith = (global: boolean) => {
		const scope = defineExtension("scope");
		const flags = { token: { type: "string", required: true } } as const;
		const ext = global ? scope.globalFlags(flags) : scope.flags(flags);
		return [new Crust("app").add(child).extend(ext), new Crust("app").extend(ext).add(child)];
	};
	for (const app of appsWith(true)) {
		await expect(unwrap(run(app, ["child", "leaf"], {}))).rejects.toThrow("Missing required flag");
	}
	for (const app of appsWith(false)) {
		expect(await run(app, ["child", "leaf"], {})).toMatchObject({
			status: "completed",
			result: "leaf",
		});
	}
});

it("keeps local flags off another Extension's commands", async () => {
	const child = defineCommand("child", (c) => c.flags({ token: { type: "number" } }));
	const pending = defineExtension("pending").add(child);
	const root = new Crust("app").extend(pending);
	const local = defineExtension("local").flags({
		token: {
			type: "string",
		},
	});
	const localExtension: Extension = local;
	await expect(snapshotApp(root.extend(localExtension))).resolves.toBeDefined();
});

it("keeps inherited provider flags below a later Context shadow", async () => {
	const provider = defineContext("shadowed")
		.flags({ inherited: { type: "string", required: true } })
		.setup(() => "original");
	const shadow = defineContext("shadowed").setup(() => 42);
	const app = new Crust("app")
		.extend(defineExtension("provider").provide(provider()))
		.command("child", (c) => c.provide(shadow()).action(() => "child"));
	expect(await run(app, ["child"], { flags: { inherited: "value" } })).toMatchObject({
		status: "completed",
		result: "child",
	});
});

it("keeps compatible conditional descendant providers lazy in either hook attachment order", async () => {
	for (const condition of [true, false]) {
		let setups = 0;
		const text = defineContext("db").setup(() => {
			setups++;
			return "db";
		});
		const compatible = defineContext("db").setup(() => {
			setups++;
			return "child";
		});
		const demand = defineExtension("conditional-demand")
			.use(text)
			.setup(async ({ ctx }) => {
				expect((await ctx.db).toUpperCase()).toBe(condition ? "CHILD" : "DB");
			});
		const leaf = defineCommand("leaf", (c) => (condition ? c.provide(compatible()) : c));
		const nested = defineCommand("nested", (c) => c.add(leaf));
		const root = new Crust("app").provide(text());
		const before = root.extend(demand).add(nested);
		const after = root.add(nested).extend(demand);
		expect(setups).toBe(0);
		await snapshotApp(before);
		await snapshotApp(after);
		expect(setups).toBe(0);
		await unwrap(run(before, ["nested", "leaf"]));
		await unwrap(run(after, ["nested", "leaf"]));
		expect(setups).toBe(2);
	}
});
