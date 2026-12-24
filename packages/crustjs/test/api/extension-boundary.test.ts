import { describe, expect, it } from "vite-plus/test";

import { defineContext } from "../../src/api/context.ts";
import type { AnyContextInstance } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import type { Extension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCrust } from "../../src/command/crust.ts";
import { snapshot as snapshotApp } from "../../src/command/invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import { executeCrust, unwrap } from "../support/helpers.ts";

describe("checked Extension attachment", () => {
	it("checks delayed command demands when the declaration is consumed", async () => {
		let calls = 0;
		const db = defineContext("db").setup(() => {
			calls++;
			return "db";
		});
		const command = defineCommand("child")
			.use(db)
			.action(() => 1);
		const extension = defineExtension("commands").add(command);
		const registrations = [extension];
		const app = defineCommand("app").extend(...registrations);
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		await expect(snapshotApp(app)).rejects.toThrow("No provider for Context");
		expect(calls).toBe(0);
	});
	it("consumes the immutable defining Extension rather than overwritten spread fields", async () => {
		const extension = defineExtension("original").add(defineCommand("child").action(() => 42));
		const copy = { ...extension, id: "forged" } as const;
		const app = defineCommand("app").extend(copy, defineExtension("forged"));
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
	const compatible = defineCommand("child")
		.provide(text.of("child"))
		.action(() => 42);
	const seen: Array<string> = [];
	const hook = defineExtension("hook")
		.use(text)
		.preRun(async ({ ctx }) => {
			seen.push((await ctx.db).toUpperCase());
		});
	const app = defineCommand("app").provide(text()).add(compatible).extend(hook);
	expect(calls).toBe(0);
	expect(await run(app, ["child"])).toMatchObject({ status: "completed", result: 42 });
	expect(seen).toEqual(["CHILD"]);
	expect(calls).toBe(0);
	const numberDb = defineContext("db").setup(() => 7);
	const unrelated = defineCommand("other")
		.provide(numberDb())
		.use(numberDb)
		.action(async ({ ctx }) => await ctx.db);
	const command = defineCommand("consumer").use(text);
	const noHook = defineExtension("commands").add(command);
	expect(
		await run(defineCommand("app").provide(text()).extend(noHook).add(unrelated), ["other"]),
	).toMatchObject({ status: "completed", result: 7 });
});

it("checks pending Extension flag relations at preparation", async () => {
	const ext = defineExtension("pending").flags({
		token: {
			type: "string",
		},
	});
	const root = defineCommand("app").extend(ext);
	const withFlag = root.flags({ token: { type: "number" } });
	await expect(snapshotApp(withFlag)).rejects.toThrow("collides");
	const owner = defineContext("owner")
		.flags({ token: { type: "number" } })
		.setup(() => 1);
	const withProvider = root.provide(owner()).use(owner);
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
	const app = defineCommand("app")
		.flags({ value: { type: "string", parse: () => value } })
		// Nest the payload to avoid ordinary async return-value thenable assimilation.
		.action(({ flags }) => ({ value: flags.value }));
	const outcome = await run(app, [], { flags: { value: "input" } });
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
	const { exitCode, stderr } = await executeCrust(app, ["deploy"]);
	expect(exitCode).toBe(1);
	expect(stderr).toContain("collides with an existing command");
};

it("rejects dynamically named Extension commands that collide with another root command at preparation", async () => {
	let configured = 0;
	// A factory with a caller-chosen name, like `skills({ commandName })`.
	const contribute = (id: string, name: string, aliases: Array<string> = []) =>
		defineExtension(id).add(
			defineCommand(name, { aliases }).defer((c) => {
				configured++;
				return c.action(() => "extension");
			}),
		);
	const deploy = defineCommand("deploy", { aliases: ["d"] }).defer((c) => {
		configured++;
		return c.action(() => "app");
	});
	await expectCollision(
		defineCommand("app").add(deploy).extend(contribute("name", "deploy")),
		"deploy",
	);
	await expectCollision(
		defineCommand("app").add(deploy).extend(contribute("onto-alias", "d")),
		"d",
	);
	await expectCollision(
		defineCommand("app")
			.add(deploy)
			.extend(contribute("alias", "ship", ["deploy"])),
		"ship",
	);
	// Added after `.extend()`.
	await expectCollision(
		defineCommand("app").extend(contribute("before-add", "deploy")).add(deploy),
		"deploy",
	);
	// Two Extensions with different ids.
	await expectCollision(
		defineCommand("app").extend(contribute("first", "lint")).extend(contribute("second", "lint")),
		"lint",
	);
	expect(configured).toBe(0);
});

it("rejects a duplicate at .extend() without removing flags an action relies on", async () => {
	const format = defineExtension("out").flags({ fmt: { type: "string", default: "text" } });
	const app = defineCommand("app")
		.extend(format)
		.action(({ flags }) => flags.fmt.toUpperCase());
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
	const app = defineCommand("app")
		.flags({ value: definition })
		.action(({ flags }) => flags.value);
	definition.parse = () => 2;
	expect(await run(app, [], { flags: { value: "input" } })).toMatchObject({
		status: "completed",
		result: 1,
	});
});

it("checks Context flag relations when an Extension or factory result is used", async () => {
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
	const direct = defineExtension("direct")
		.flags(flags)
		.provide(...provided);
	const factory = defineExtension("factory").factory((extension) =>
		extension.flags(flags).provide(...provided),
	);
	await expect(snapshotApp(defineCommand("app").extend(direct).use(owner))).rejects.toThrow(
		"collides",
	);
	await expect(snapshotApp(defineCommand("app").extend(factory()).use(owner))).rejects.toThrow(
		"collides",
	);
	const peers = defineExtension("peers").provide(owner(), peer());
	await expect(snapshotApp(defineCommand("app").extend(peers).use(owner, peer))).rejects.toThrow(
		"collides",
	);
});

it("rejects duplicate defaults inside checked Extensions with or without flags", async () => {
	const old = defineContext("owner")
		.flags({ old: { type: "string" } })
		.setup(() => "old");
	const current = defineContext("owner")
		.flags({ current: { type: "string" } })
		.setup(() => "current");
	const ext = defineExtension("replacement").provide(old(), current());
	const duplicate = expect.objectContaining({
		code: "DEFINITION",
		details: expect.objectContaining({ reason: "duplicate-owner" }),
	});
	await expect(snapshotApp(defineCommand("app").extend(ext))).rejects.toThrow(duplicate);
	const emptyOld = defineContext("empty").setup(() => "old");
	const emptyNew = defineContext("empty").setup(() => "new");
	const empty = defineExtension("empty-replacement").provide(emptyOld(), emptyNew());
	await expect(snapshotApp(defineCommand("app").extend(empty))).rejects.toThrow(duplicate);
	const repeated = defineExtension("repeated-owned").provide(old(), old());
	await expect(snapshotApp(defineCommand("app").extend(repeated))).rejects.toThrow(duplicate);
});

it("keeps root providers' flags off contributed commands that do not use them", async () => {
	let declarations = 0;
	let setups = 0;
	const owner = defineContext("owner")
		.flags({ token: { type: "string" } })
		.setup(() => {
			setups++;
			return 1;
		});
	const child = defineCommand("child").defer((c) => {
		declarations++;
		return c.flags({ token: { type: "number" } });
	});
	const ext = defineExtension("pending-commands").add(defineCommand("parent").add(child));
	const widened: AnyContextInstance = owner();
	const app = defineCommand("app").extend(ext).provide(widened).use(owner);
	expect(declarations).toBe(0);
	const snapshot = await snapshotApp(app);
	expect(snapshot.flags.token?.type).toBe("string");
	expect(snapshot.subCommands.parent?.subCommands.child?.flags.token?.type).toBe("number");
	expect(setups).toBe(0);
});

it("checked Extensions validate earlier pending commands against new flags and provider flags lazily", async () => {
	for (const source of ["flags", "provider"] as const) {
		let declarations = 0;
		let setups = 0;
		const owner = defineContext("owner")
			.flags({ token: { type: "string" } })
			.setup(() => {
				setups++;
				return 1;
			});
		const child = defineCommand("child").defer((c) => {
			declarations++;
			return c.flags({ token: { type: "boolean" } });
		});
		const pending = defineExtension("pending").add(defineCommand("parent").add(child));
		// A provided Context reaches every command only when the Extension's hooks use it.
		const addition =
			source === "flags"
				? defineExtension("addition").globalFlags({ token: { type: "string" } })
				: defineExtension("addition").use(owner).provide(owner());
		const root = defineCommand("app").extend(pending);
		const app = root.extend(addition);
		expect(declarations).toBe(0);
		expect(setups).toBe(0);
		await expect(snapshotApp(app)).rejects.toThrow("collides");
		expect(declarations).toBe(1);
		expect(setups).toBe(0);
		const snapshot = await snapshotApp(root);
		expect(snapshot.subCommands.parent?.subCommands.child?.flags.token?.type).toBe("boolean");
		// The flags of Contexts hooks use are checked at runtime only, so this union type-checks.
		await expect(
			snapshotApp(defineCommand("app").extend(addition).extend(pending)),
		).rejects.toThrow("collides");
	}
});

it("checked inputs validate open provider flags only where they are parsed", async () => {
	const owner = defineContext("owner")
		.flags({ token: { type: "string", required: true } })
		.setup(() => 1);
	const providers = [owner()];
	const child = defineCommand("child").add(defineCommand("leaf").action(() => "leaf"));
	const inherited = defineCommand("app")
		.provide(...providers)
		.use(owner)
		.add(child);
	// @ts-expect-error -- intentionally omit the required token for runtime validation
	await expect(unwrap(run(inherited, [], {}))).rejects.toThrow("Missing required flag");
	expect(await run(inherited, ["child", "leaf"], {})).toMatchObject({
		status: "completed",
		result: "leaf",
	});
	expect(
		await run(
			defineCommand("app")
				.add(child)
				.provide(...providers),
			["child", "leaf"],
		),
	).toMatchObject({ status: "completed", result: "leaf" });
	const appsWith = (global: boolean) => {
		const scope = defineExtension("scope");
		const flags = { token: { type: "string", required: true } } as const;
		const ext = global ? scope.globalFlags(flags) : scope.flags(flags);
		return [
			defineCommand("app").add(child).extend(ext),
			defineCommand("app").extend(ext).add(child),
		];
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
	const child = defineCommand("child").flags({ token: { type: "number" } });
	const pending = defineExtension("pending").add(child);
	const root = defineCommand("app").extend(pending);
	const local = defineExtension("local").flags({
		token: {
			type: "string",
		},
	});
	const localExtension: Extension = local;
	const snapshot = await snapshotApp(root.extend(localExtension));
	expect(snapshot.flags.token?.type).toBe("string");
	expect(snapshot.subCommands.child?.flags.token?.type).toBe("number");
});

it("does not inherit default provider flags below a local Context shadow", async () => {
	const provider = defineContext("shadowed")
		.flags({ inherited: { type: "string", required: true } })
		.setup(() => "original");
	const shadow = defineContext("shadowed").setup(() => 42);
	const app = defineCommand("app")
		.extend(defineExtension("provider").provide(provider()))
		.add(
			defineCommand("child")
				.provide(shadow())
				.use(shadow)
				.action(({ ctx }) => ctx.shadowed),
		);
	expect(await run(app, ["child"])).toMatchObject({ status: "completed", result: 42 });
	// @ts-expect-error -- a shadowed default does not add flags
	await expect(unwrap(run(app, ["child"], { flags: { inherited: "value" } }))).rejects.toThrow(
		"Unknown flag",
	);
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
		const leaf = defineCommand("leaf").defer((c) => (condition ? c.provide(compatible()) : c));
		const nested = defineCommand("nested").add(leaf);
		const root = defineCommand("app").provide(text());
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
