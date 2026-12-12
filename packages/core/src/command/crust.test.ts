import { inspect } from "node:util";

import type { StandardSchema } from "@crustjs/utils/schema";
import { getAmbientTerminalIO } from "@crustjs/utils/terminal";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { bagOf, defined, lineSink, messageOf, unwrap } from "../../tests/helpers.ts";
import { defineContext } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type {
	AnyExtension,
	ExtensionBuilder,
	ExtensionContext,
	ExtensionDefaults,
} from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type {
	CommandValues,
	FlagsDef,
	NoKeys,
	ParsedFlagValue,
	RunInputPayload,
} from "../types.ts";
import type { BuilderState } from "./crust-types.ts";
import { Crust, defineCommand } from "./crust.ts";
import type { AnyCrust, CommandDefinition, CommandDefinitionBuilder } from "./crust.ts";
import type { CommandGroupBuilder } from "./group.ts";
import { bindDefaults, bindText, bindInput } from "./input-binding.ts";
import { unknownCommand } from "./router.ts";
import { run as runApp } from "./run-invocation.ts";
import type { CommandSnapshot } from "./snapshot.ts";

/**
 * Default IO writes one `text\n` per call, straight to fd 1/2 outside Windows and through the
 * process streams on Windows; capture each as a line for the mapped fds and pass every other
 * write through. Restore with `vi.restoreAllMocks()`.
 */
function captureDefaultIO(fds: { 1?: () => Array<string>; 2?: () => Array<string> }): void {
	if (process.platform === "win32") {
		for (const [fd, stream] of [
			[1, process.stdout],
			[2, process.stderr],
		] as const) {
			const lines = fds[fd];
			if (!lines) {
				continue;
			}
			vi.spyOn(stream, "write").mockImplementation((chunk: string | Uint8Array) => {
				lines().push(Buffer.from(chunk).toString("utf8").replace(/\n$/, ""));
				return true;
			});
		}
		return;
	}
	const fs = process.getBuiltinModule("node:fs");
	const writeSync = fs.writeSync;
	// Vitest types the mock by the string overload of `writeSync`; Core calls the other one, bytes at an offset.
	vi.spyOn(fs, "writeSync").mockImplementation((fd, buffer: string | Uint8Array, offset) => {
		const lines = (fd === 1 || fd === 2) && fds[fd]?.();
		if (!lines) {
			// One call per overload: the third argument is a file position for a string and an offset for bytes.
			return typeof buffer === "string"
				? writeSync(fd, buffer, offset)
				: writeSync(fd, buffer, offset);
		}
		if (typeof buffer === "string") {
			throw new TypeError(`Expected bytes on descriptor ${fd}, got text`);
		}
		const start = offset ?? 0;
		lines.push(Buffer.from(buffer.subarray(start)).toString("utf8").replace(/\n$/, ""));
		return buffer.length - start;
	});
}

// ────────────────────────────────────────────────────────────────────────────
// Constructor
// ────────────────────────────────────────────────────────────────────────────

describe("Crust constructor", () => {
	it("does not carry sibling-only metadata onto the root", async () => {
		const snapshot = await new Crust("my-cli", {
			// @ts-expect-error -- aliases belong to defineCommand() config
			aliases: ["cli"],
		}).snapshot();
		expect(snapshot.meta.aliases).toBeUndefined();
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Builder methods — immutability + non-mutation invariants
// ────────────────────────────────────────────────────────────────────────────

describe("Crust builder methods — immutability + non-mutation", () => {
	type BuilderCase = readonly [name: string, apply: (app: Crust) => AnyCrust];

	const builderCases: ReadonlyArray<BuilderCase> = [
		[".flags()", (app) => app.flags({ verbose: { type: "boolean" } })],
		[".args()", (app) => app.args({ name: "file", type: "string" })],
		[
			".provide()",
			(app) =>
				app.provide(
					defineContext("auth")
						.flags({ "api-key": { type: "string" } })
						.setup(() => ({}))(),
				),
		],
		[".add()", (app) => app.add(defineCommand("sub", (command) => command))],
		[".action()", (app) => app.action(() => {})],
	];

	it.each(builderCases)("%s does not mutate the original builder", async (_name, apply) => {
		const app = new Crust("test");
		const before = await new Crust("test").snapshot();
		apply(app);
		expect(await app.snapshot()).toEqual(before);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// .flags()
// ────────────────────────────────────────────────────────────────────────────

describe("Crust .flags()", () => {
	it("repeated .flags() calls accumulate runtime and action types", async () => {
		let received: { first: boolean | undefined; second: string | undefined } | undefined;
		const app = new Crust("test")
			.flags({ first: { type: "boolean" } })
			.flags({ second: { type: "string" } })
			.action(({ flags }) => {
				type _First = Expect<Equal<typeof flags.first, boolean | undefined>>;
				type _Second = Expect<Equal<typeof flags.second, string | undefined>>;
				received = flags;
			});

		await unwrap(runApp(app, [], { flags: { first: true, second: "value" } }));
		expect(received).toEqual({ first: true, second: "value" });
		expect((await app.snapshot()).flags).toEqual({
			first: { type: "boolean", negatable: false },
			second: { type: "string", negatable: false },
		});
	});
});

describe("Crust .flags() records", () => {
	it("registers keys in insertion order across calls", async () => {
		const app = new Crust("test")
			.flags({ zeta: { type: "boolean", short: "z" }, "dry-run": { type: "boolean" } })
			.flags({ alpha: { type: "string", aliases: ["a-alias"] } });
		const { flags } = await app.snapshot();
		expect(Object.keys(flags)).toEqual(["zeta", "dry-run", "alpha"]);
		expect(flags).toEqual({
			zeta: { type: "boolean", short: "z", negatable: false },
			"dry-run": { type: "boolean", negatable: false },
			alpha: { type: "string", aliases: ["a-alias"], negatable: false },
		});
	});

	it("copies each definition and ignores symbol keys TypeScript did not see", async () => {
		const out = { type: "string" as const, short: "o" };
		const hidden = Symbol("hidden");
		const app = new Crust("test")
			// @ts-expect-error -- TypeScript rejects symbol keys; untyped callers get them ignored
			.flags({ out, [hidden]: { type: "string", default: "hidden" } })
			.action(({ flags }) => {
				expect(Reflect.ownKeys(flags)).toEqual(["out"]);
			});
		out.short = "x";
		expect((await app.snapshot()).flags).toEqual({
			out: { type: "string", short: "o", negatable: false },
		});
		await unwrap(runApp(app, [], { flags: { out: "value" } }));
	});

	it("ignores symbol definitions in Context setup and Extension hooks", async () => {
		const hidden = Symbol("hidden");
		const seen: Array<Array<PropertyKey>> = [];
		const context = defineContext("symbols")
			// @ts-expect-error -- TypeScript rejects symbol keys; untyped callers get them ignored
			.flags({ [hidden]: { type: "string", default: "hidden" } })
			.setup(({ flags }) => {
				seen.push(Reflect.ownKeys(flags));
			});
		const extension = defineExtension("symbols")
			// @ts-expect-error -- as above
			.flags({ [hidden]: { type: "string", default: "hidden" } })
			.preRun(({ flags }) => {
				seen.push(Reflect.ownKeys(flags));
			})
			.postRun(({ flags }) => {
				seen.push(Reflect.ownKeys(flags));
			});
		await unwrap(
			runApp(
				new Crust("test")
					.provide(context())
					.extend(extension)
					.action(async ({ ctx }) => {
						await ctx.symbols;
					}),
				[],
			),
		);
		expect(seen).toEqual([[], [], []]);
	});

	it.each([false, true])(
		"preserves conditional definitions across calls (present: %s)",
		async (present) => {
			const definitions: NoKeys | { port: { type: "number"; default: number } } = present
				? { port: { type: "number", default: 3 } }
				: {};
			const extension = defineExtension("conditional")
				.flags(definitions)
				.flags({ quiet: { type: "boolean", default: false } });
			const context = defineContext("conditional")
				.flags(definitions)
				.flags({ quiet: { type: "boolean", default: false } })
				.setup(({ flags }) => flags);
			const expected = present ? { port: 3, quiet: false } : { quiet: false };
			await unwrap(
				runApp(
					new Crust("test").extend(extension).action(({ flags }) => {
						expect(flags).toEqual(expected);
					}),
					[],
				),
			);
			expect(
				await new Crust("test")
					.provide(context())
					.action(async ({ ctx }) => {
						expect(await ctx.conditional).toEqual(expected);
					})
					.execute({ argv: [] }),
			).toBe(0);
		},
	);
});

// ────────────────────────────────────────────────────────────────────────────
// .args()
// ────────────────────────────────────────────────────────────────────────────

describe("Crust .args()", () => {
	it("copies scalar arg definition fields (decoupled from caller)", async () => {
		const argDef = {
			name: "file" as const,
			type: "string" as const,
			description: "orig",
		};
		const app = new Crust("test").args(argDef);

		argDef.description = "changed";
		expect((await app.snapshot()).args[0]?.description).toBe("orig");
	});

	it("repeated .args() calls append in positional order and preserve action types", async () => {
		let received: { source: string; destination: string } | undefined;
		const app = new Crust("copy")
			.args({ name: "source", type: "string", required: true })
			.args({ name: "destination", type: "string", required: true })
			.action(({ args }) => {
				type _Source = Expect<Equal<typeof args.source, string>>;
				type _Destination = Expect<Equal<typeof args.destination, string>>;
				received = args;
			});

		await unwrap(runApp(app, [], { args: { source: "from", destination: "to" } }));
		expect(received).toEqual({ source: "from", destination: "to" });
		expect((await app.snapshot()).args.map((arg) => arg.name)).toEqual(["source", "destination"]);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Command metadata
// ────────────────────────────────────────────────────────────────────────────

describe("command metadata", () => {
	it("preserves root metadata through builder calls", async () => {
		const app = new Crust("test", {
			description: "A test command",
			version: "1.2.3",
			usage: "test [options]",
		})
			.flags({ verbose: { type: "boolean" } })
			.args({ name: "file", type: "string" });

		expect(await app.snapshot()).toMatchObject({
			meta: {
				name: "test",
				description: "A test command",
				version: "1.2.3",
				usage: "test [options]",
			},
			flags: { verbose: { type: "boolean" } },
			args: [{ name: "file", type: "string" }],
		});
	});

	it("applies definition metadata from config", async () => {
		const app = new Crust("cli").add(
			defineCommand(
				"sub",
				{ description: "A subcommand", usage: "cli sub [options]" },
				(command) => command,
			),
		);

		expect((await app.snapshot()).subCommands.sub?.meta).toEqual({
			name: "sub",
			description: "A subcommand",
			usage: "cli sub [options]",
		});
	});

	it("applies inline command metadata from config and routes its aliases", async () => {
		const app = new Crust("cli").command(
			"list",
			{ description: "List items", aliases: ["ls"], hidden: true },
			(command) => command.action(() => "listed"),
		);

		expect((await app.snapshot()).subCommands.list?.meta).toEqual({
			name: "list",
			description: "List items",
			aliases: ["ls"],
			hidden: true,
		});
		expect(await runApp(app, ["ls"])).toMatchObject({ status: "completed", result: "listed" });
		const alias: ReadonlyArray<string> = ["list"];
		expect(() => app.command("other", { aliases: alias }, (command) => command)).toThrow(
			'Command name "other" is already registered on this command',
		);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// .add() — Runtime tests
// ────────────────────────────────────────────────────────────────────────────

describe("Crust .add() with inline definitions", () => {
	it("rejects a nested definition with a missing Context demand", async () => {
		const db = defineContext("db").setup(() => "db");
		const nested = defineCommand("grandchild", (command) => command.use(db));
		const definition = defineCommand("child", (command) => command.add(nested));

		// @ts-expect-error -- runtime regression deliberately exercises the consuming check.
		await expect(new Crust("cli").add(definition).snapshot()).rejects.toThrow(
			'No provider for Context "db"',
		);
	});

	it("lets a group forward its children's Contexts without parsing their flags", async () => {
		const config = defineContext("config")
			.flags({ cwd: { type: "string", default: "." } })
			.setup(({ flags }) => flags.cwd);
		const bump = defineCommand("bump", (command) =>
			command.use(config).action(async ({ ctx }) => await ctx.config),
		);
		const app = new Crust("cli")
			.provide(config())
			.add(defineCommand("version", (command) => command.add(bump)));

		expect(await runApp(app, ["version", "bump"], { flags: { cwd: "x" } })).toMatchObject({
			status: "completed",
			result: "x",
		});
		expect((await app.snapshot()).subCommands.version?.flags).toEqual({});
	});

	it("gives a command the Contexts of an Extension it uses", async () => {
		const greeter = defineContext("greeter").setup(() => (name: string) => `hi ${name}`);
		const greeting = defineExtension("test:greeting")
			.provide(greeter())
			.factory((extension) => extension);
		const hello = defineCommand("hello", (command) =>
			command.use(greeting).action(async ({ ctx }) => (await ctx.greeter)("factory")),
		);
		const hey = defineCommand("hey", (command) =>
			command.use(greeting()).action(async ({ ctx }) => (await ctx.greeter)("instance")),
		);
		const app = new Crust("cli").extend(greeting()).add(hello, hey);

		expect(await runApp(app, ["hello"], {})).toMatchObject({
			status: "completed",
			result: "hi factory",
		});
		expect(await runApp(app, ["hey"], {})).toMatchObject({
			status: "completed",
			result: "hi instance",
		});
	});

	it("checks the Contexts of a used Extension instance, not only its id", async () => {
		const db = defineContext("db").setup(() => "db");
		const base = defineExtension("test:storage");
		const full = base.provide(db());
		const query = defineCommand("query", (command) => command.use(full));

		// @ts-expect-error -- runtime regression: the extended same-id variant provides no db.
		const app = new Crust("cli").extend(base).add(query);
		await expect(app.snapshot()).rejects.toThrow('No provider for Context "db"');
	});

	it("does not demand the dependencies an .of() value of a used Extension dropped", async () => {
		const config = defineContext("config").setup(() => "configuration");
		const db = defineContext("db")
			.use(config)
			.setup(async ({ ctx }) => `db:${await ctx.config}`);
		const bound = defineExtension("test:bound").provide(db.of("bound db"));
		const query = defineCommand("query", (command) =>
			command.use(bound).action(async ({ ctx }) => await ctx.db),
		);

		const app = new Crust("cli").extend(bound).add(query);
		expect(await runApp(app, ["query"], {})).toMatchObject({
			status: "completed",
			result: "bound db",
		});
	});

	it("matches a used Extension copy by its defining id, as .extend() does", async () => {
		const value = defineContext("value").setup(() => "ok");
		const original = defineExtension("test:original").provide(value());
		const copy = { ...original, id: "test:copy" };
		const query = defineCommand("query", (command) =>
			command.use(copy).action(async ({ ctx }) => await ctx.value),
		);

		const app = new Crust("cli").extend(copy).add(query);
		expect(await runApp(app, ["query"], {})).toMatchObject({ status: "completed", result: "ok" });
	});

	it("rejects a command that uses an Extension the application does not extend", async () => {
		const greeter = defineContext("greeter").setup(() => "hi");
		const greeting = defineExtension("test:greeting")
			.provide(greeter())
			.factory((extension) => extension);
		const hello = defineCommand("hello", (command) => command.use(greeting));

		// @ts-expect-error -- runtime regression deliberately exercises the preparation check.
		const app = new Crust("cli").add(hello);
		const error = await app.snapshot().catch((error_: unknown) => error_);
		expect(error).toBeInstanceOf(CrustError);
		expect(error).toMatchObject({
			code: "DEFINITION",
			message:
				'Command "cli hello" uses Extension "test:greeting", which the application does not extend',
			details: { subject: "extension", name: "test:greeting", reason: "missing-extension" },
		});
	});
});

describe("Crust .group()", () => {
	it("forwards g.command() to the builder's own command(), which a subclass may override", async () => {
		class InlineOnly extends Crust {
			override add(): never {
				throw new Error("no reusable definitions");
			}
		}
		class NoInline extends Crust {
			override command(): never {
				throw new Error("no inline commands");
			}
		}

		const app = new InlineOnly("cli").group("G", (g) =>
			g.command("child", (c) => c.action(() => "ran")),
		);

		expect(await unwrap(runApp(app, ["child"]))).toMatchObject({
			status: "completed",
			result: "ran",
		});
		expect(() => new NoInline("cli").group("G", (g) => g.command("child", (c) => c))).toThrow(
			"no inline commands",
		);
	});

	it("rejects a block that returns a group builder it was not handed", () => {
		const foreign = expect.objectContaining({
			code: "DEFINITION",
			message:
				'Group "G" block must return the group builder it received or one its calls returned',
			details: { subject: "command", name: "cli", reason: "foreign-group-handle" },
		});
		const leaf = defineCommand("leaf", (c) => c.action(() => {}));
		let saved: CommandGroupBuilder<BuilderState> | undefined;
		new Crust("other").group("Other", (g) => (saved = g.add(leaf)));
		const fromOtherApp = defined(saved, "the group builder a block saved");
		expect(() => new Crust("cli").group("G", () => fromOtherApp)).toThrow(foreign);

		expect(() =>
			new Crust("cli")
				.group("Sibling", (g) => (saved = g.add(leaf)))
				.group("G", () => defined(saved, "the group builder a block saved")),
		).toThrow(foreign);

		expect(() => new Crust("cli").group("G", (g) => new Proxy(g.add(leaf), {}))).toThrow(foreign);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// .extend() — Runtime tests
// ────────────────────────────────────────────────────────────────────────────

/**
 * An Extension the types reject where it is registered: it provides a Context that an earlier
 * registration already provides. Core settles the repeat when the app is prepared.
 */
function unchecked(extension: AnyExtension): never {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- passes the rejected Extension through, to reach what Core does with it at run time
	return extension as never;
}

describe("Crust .extend()", () => {
	it("deduplicates the same Extension object before hooks and Context setup", async () => {
		let preRuns = 0;
		let sections = 0;
		let setups = 0;
		let disposals = 0;
		const resource = defineContext("resource").setup(() => {
			setups++;
			return {
				[Symbol.dispose]() {
					disposals++;
				},
			};
		});
		const extension = defineExtension("deduplicated")
			.provide(resource())
			.preRun(() => {
				preRuns++;
			})
			.sections(() => {
				sections++;
				return [];
			});
		const base = new Crust("test").extend(extension).action(async ({ ctx }) => {
			await ctx.resource;
		});
		// Duplicate ids are runtime-only.
		const app = base.extend(unchecked(extension));

		await app.snapshot();
		await unwrap(runApp(app, []));

		expect({ preRuns, sections, setups, disposals }).toEqual({
			preRuns: 1,
			sections: 1,
			setups: 1,
			disposals: 1,
		});
	});

	it("keeps the last Extension registration for a shared id", async () => {
		const id = "shared";
		const calls: Array<string> = [];
		const firstResource = defineContext("firstResource")
			.flags({ legacyProvider: { type: "boolean" } })
			.setup(() => {
				calls.push("first:setup");
				return { [Symbol.dispose]: () => calls.push("first:dispose") };
			});
		const secondResource = defineContext("secondResource").setup(() => {
			calls.push("second:setup");
			return { [Symbol.dispose]: () => calls.push("second:dispose") };
		});
		const first = defineExtension(id)
			.provide(firstResource())
			.flags({ legacy: { type: "boolean" } })
			.add(defineCommand("legacy", (command) => command))
			.preRun(() => void calls.push("first:preRun"))
			.sections(() => (calls.push("first:sections"), []));
		const second = defineExtension(id)
			.provide(secondResource())
			.flags({ current: { type: "boolean" } })
			.add(defineCommand("current", (command) => command))
			.preRun(() => void calls.push("second:preRun"))
			.sections(() => (calls.push("second:sections"), []));
		const app = new Crust("test")
			.extend(first)
			.extend(second)
			.action(async ({ ctx }) => {
				expect(Object.hasOwn(ctx, "firstResource")).toBe(false);
				await ctx.secondResource;
			});

		const snapshot = await app.snapshot();
		expect(snapshot.flags.current).toBeDefined();
		expect(snapshot.flags.legacy).toBeUndefined();
		expect(snapshot.flags.legacyProvider).toBeUndefined();
		expect(snapshot.subCommands.current).toBeDefined();
		expect(snapshot.subCommands.legacy).toBeUndefined();
		await unwrap(runApp(app, []));

		expect(calls).toEqual(["second:sections", "second:preRun", "second:setup", "second:dispose"]);
	});

	it("moves re-registered Extension providers to the last registration", async () => {
		let value: unknown;
		const fromA = defineContext("sharedProvider").setup(() => "A");
		const fromB = defineContext("sharedProvider").setup(() => "B");
		const a = defineExtension("provider-a").provide(fromA());
		const b = defineExtension("provider-b").provide(fromB());
		const app = new Crust("test")
			.extend(a)
			.extend(unchecked(b))
			.extend(unchecked(a))
			.action(async ({ ctx }) => {
				value = await bagOf(ctx).sharedProvider;
			});

		await unwrap(runApp(app, []));
		expect(value).toBe("A");
	});

	it("replaces an inherited Extension provider on existing descendants", async () => {
		let value: unknown;
		const original = defineContext("resource").setup(() => "original");
		const replacement = defineContext("resource").setup(() => "replacement");
		const child = defineCommand("child", (command) =>
			command.action(async ({ ctx }) => {
				value = await bagOf(ctx).resource;
			}),
		);
		const app = new Crust("test")
			.extend(defineExtension("original-provider").provide(original()))
			.add(child)
			.extend(unchecked(defineExtension("replacement-provider").provide(replacement())));

		await unwrap(runApp(app, ["child"]));
		expect(value).toBe("replacement");
	});

	it("rejects an Extension provider flag colliding with a local flag at preparation", async () => {
		const id = "flag-provider";
		const provider = defineContext("flagProvider")
			.flags({ mode: { type: "number", aliases: ["extension-mode"] } })
			.setup(() => ({}));
		const first = defineExtension(id).provide(provider());
		const app = new Crust("test").flags({
			mode: {
				type: "string",
				aliases: ["local-mode"],
			},
		});
		const extended = app.extend(first);
		await expect(extended.snapshot()).rejects.toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				details: expect.objectContaining({ reason: "flag-collision" }),
			}),
		);
		// Only the final registration for an id is applied, so a replacement rescues it,
		// on the root and on children added before or after the conflicting registration.
		const child = defineCommand("child", (command) =>
			command.flags({ mode: { type: "string" } }).action(() => "ran"),
		);
		const addedBefore = new Crust("test").add(child).extend(first).extend(defineExtension(id));
		const replaced = [
			extended.extend(defineExtension(id)),
			addedBefore,
			new Crust("test").extend(first).add(child).extend(defineExtension(id)),
		];
		for (const candidate of replaced) {
			await expect(candidate.snapshot()).resolves.toBeDefined();
		}
		expect(await runApp(addedBefore, ["child"])).toMatchObject({
			status: "completed",
			result: "ran",
		});
	});

	it("keeps a local provider override across unrelated .extend() calls", async () => {
		let value: string | undefined;
		const resource = defineContext("resource").setup(() => "extension");
		const name: string = "resource";
		const local = [defineContext(name).setup(() => "local")()];
		const providing = defineExtension("providing").provide(resource());
		const app = new Crust("test")
			.extend(providing)
			// Dynamically named providers retain the runtime last-write-wins policy.
			.provide(...local)
			.extend(defineExtension("unrelated"))
			.action(async ({ ctx }) => {
				value = await ctx.resource;
			});

		await unwrap(runApp(app, [], {}));
		expect(value).toBe("local");
		// Re-registering moves the provider after the local one.
		await unwrap(runApp(app.extend(providing), [], {}));
		expect(value).toBe("extension");
	});

	it("lets an Extension replace a root provider registered before it, as the types infer", async () => {
		const local = defineContext("value")
			.sections({ title: "Local", body: "local" })
			.setup(() => 123);
		const remote = defineContext("value")
			.sections({ title: "Remote", body: "remote" })
			.setup(() => "extension");
		// A non-tuple list opts out of the duplicate-name check, so this compiles
		// and infers the Extension's value.
		const providers = [local()];
		const upper = defineCommand("upper", (command) =>
			command.use(remote).action(async ({ ctx }) => (await ctx.value).toUpperCase()),
		);
		// TypeScript rejects a command added before `.extend()` that demands either value,
		// so this one reads it untyped.
		const before = defineCommand("before", (command) =>
			command.action(async ({ ctx }) => await bagOf(ctx).value),
		);
		const app = new Crust("test")
			.provide(...providers)
			.add(before)
			.extend(defineExtension("provider").provide(remote()))
			.add(upper)
			.action(async ({ ctx }) => {
				const value: string = await ctx.value;
				return value.toUpperCase();
			});

		expect(await runApp(app, [])).toMatchObject({ status: "completed", result: "EXTENSION" });
		expect(await runApp(app, ["upper"])).toMatchObject({
			status: "completed",
			result: "EXTENSION",
		});
		expect(await runApp(app, ["before"])).toMatchObject({
			status: "completed",
			result: "extension",
		});
		const titles = (await app.snapshot()).meta.sections?.map(({ title }) => title);
		expect(titles).toEqual(["Remote"]);
	});

	it("preserves interleaved local and Context flag order across .extend()", async () => {
		const owner = defineContext("owner")
			.flags({ bFlag: { type: "boolean" } })
			.setup(() => ({}));
		const app = new Crust("test")
			.flags({ aFlag: { type: "boolean" } })
			.provide(owner())
			.extend(defineExtension("order-noop"))
			.action(() => {});

		const snapshot = await app.snapshot();
		expect(Object.keys(snapshot.flags)).toEqual(["aFlag", "bFlag"]);
	});
});

describe("Extension application at prepare time", () => {
	it("rejects an Extension flag colliding with a subcommand's local flag at preparation", async () => {
		const themer = defineExtension("themer").flags({
			mode: {
				type: "boolean",
			},
		});
		const sub = defineCommand("sub", (cmd) =>
			cmd.flags({ mode: { type: "string" } }).action(() => {}),
		);
		const appWithSub = new Crust("cli").add(sub);
		const extended = appWithSub.extend(themer);
		await expect(extended.snapshot()).rejects.toThrow("collides");

		const appWithExt = new Crust("cli").extend(themer);
		const added = appWithExt.add(sub);
		await expect(added.snapshot()).rejects.toThrow("collides");
	});

	it("Extension command definitions are routable, validated, and receive recursive flags", async () => {
		const lines: Array<string> = [];
		const errors: Array<string> = [];
		const completion = defineExtension("completion")
			.add(
				defineCommand("completion", (command) =>
					command
						.args({
							name: "shell",
							type: "string",
							required: true,
							choices: ["bash", "zsh"],
						})
						.action(({ args, flags, rootCommand }) => {
							lines.push(
								`completion:${args.shell}:${String((flags as Record<string, ParsedFlagValue>).verbose)}:${rootCommand.meta.name}`,
							);
						}),
				),
			)
			.onError((error) => {
				if (!(error instanceof CrustError)) {
					throw error;
				}
				errors.push(error.code);
				return () => {};
			});
		const verbose = defineExtension("verbose").flags({
			verbose: {
				type: "boolean",
			},
		});

		const app = new Crust("cli").extend(completion, verbose).action(() => {});

		const originalExitCode = process.exitCode;
		try {
			await app.execute({ argv: ["completion", "bash", "--verbose"] });
			await app.execute({ argv: ["completion", "fish"] });
			await app.execute({ argv: ["completion"] });
		} finally {
			process.exitCode = originalExitCode ?? 0;
		}
		expect(lines).toEqual(["completion:bash:true:cli"]);
		expect(errors).toEqual(["PARSE", "VALIDATION"]);
	});

	it("does not cache a failed preparation: a throwing recipe is retried", async () => {
		let attempts = 0;
		const flaky = defineExtension("flaky").add(
			defineCommand("sub", (command) => {
				attempts++;
				if (attempts === 1) {
					throw new Error("recipe boom");
				}
				return command.action(() => {});
			}),
		);
		const app = new Crust("cli").extend(flaky).action(() => {});

		await expect(app.snapshot()).rejects.toThrow("recipe boom");
		await app.snapshot();

		expect(attempts).toBe(2);
	});
});

function bindingApp(...payloads: Array<RunInputPayload>) {
	const preRunSeen: Array<unknown> = [];
	const received: Array<unknown> = [];
	const binder = defineExtension("binder").preRun((ctx) => {
		for (const payload of payloads) {
			bindInput(ctx, payload);
		}
		preRunSeen.push({ args: { ...ctx.args }, flags: { ...ctx.flags } });
	});
	const app = new Crust("cli")
		.flags({
			name: { type: "string", default: "dflt" },
			port: { type: "number", env: "BIND_PORT" },
			verbose: { type: "boolean", default: false, negatable: true },
			tags: { type: "string", multiple: true, delimiter: "," },
		})
		.args({ name: "source", type: "string" })
		.args({ name: "target", type: "string", default: "out" })
		.extend(binder)
		.action(({ args, flags }) => void received.push({ args, flags }));
	async function execute(argv: Array<string>) {
		const stderr: Array<string> = [];
		const exitCode = await app.execute({
			argv,
			io: { stdout: { write() {} }, stderr: lineSink(stderr) },
		});
		return { exitCode, stderr: stderr.join("\n") };
	}
	return { app, execute, preRunSeen, received };
}

const bindingExtension = (id: string, payload: RunInputPayload) =>
	defineExtension(id).setup((ctx) => bindInput(ctx, payload));

const megabytes = (raw: string) => {
	const match = /^(\d+)m$/.exec(raw);
	if (!match) {
		throw new Error("use a number followed by m");
	}
	return Number(match[1]) * 1024 * 1024;
};

type Text = Parameters<typeof bindText>[1];

async function executeWithText(text: Text, argv: Array<string>, required: boolean) {
	const stderr: Array<string> = [];
	const stdoutLines: Array<string> = [];
	const tags = required
		? ({ type: "string", multiple: true, delimiter: ",", required } as const)
		: ({ type: "string", multiple: true, delimiter: ",", default: ["d"] } as const);
	const exitCode = await new Crust("cli")
		.flags({ tags })
		.extend(defineExtension("text").preRun((ctx) => bindText(ctx, text)))
		.action(({ flags, stdout }) => stdout(JSON.stringify(flags.tags)))
		.execute({ argv, io: { stdout: lineSink(stdoutLines), stderr: lineSink(stderr) } });
	return { exitCode, stdout: stdoutLines.join("\n"), stderr: stderr.join("\n") };
}

/** An app with `extensions`; its action returns what it receives and the sources `preRun` saw. */
function defaultsApp(...extensions: Array<ExtensionBuilder>) {
	let sources: ExtensionContext["sources"] | undefined;
	const app = new Crust("cli")
		.flags({
			region: { type: "string", env: "DEFAULTS_REGION" },
			replicas: { type: "number", default: 1 },
			force: { type: "boolean" },
			tags: { type: "string", multiple: true },
			label: { type: "string" },
		})
		.args({ name: "service", type: "string" })
		.extend(
			...extensions,
			defineExtension("sources").preRun((ctx) => void (sources = ctx.sources)),
		)
		.action(({ args, flags }) => ({ args, flags, sources }));
	async function execute(argv: Array<string>) {
		const stderr: Array<string> = [];
		const stdout: Array<string> = [];
		const exitCode = await app.execute({
			argv,
			io: { stdout: lineSink(stdout), stderr: lineSink(stderr) },
		});
		return { exitCode, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
	}
	return { app, execute };
}

const supplying = (id: string, defaults: ExtensionDefaults) =>
	defineExtension(id).defaults((ctx) => bindDefaults(ctx, defaults));

function recordingApp(bind: (ctx: ExtensionContext) => void = () => {}) {
	const seen: Array<ExtensionContext["sources"]> = [];
	const recorder = defineExtension("recorder")
		.setup((ctx) => {
			seen.push(ctx.sources);
			bind(ctx);
		})
		.preRun((ctx) => void seen.push(ctx.sources))
		.onError((_error, ctx) => void seen.push(ctx.sources));
	const app = new Crust("cli")
		.flags({
			name: { type: "string", default: "dflt" },
			verbose: { type: "boolean", short: "V" },
			color: { type: "boolean", negatable: true },
			port: { type: "number", env: "SOURCES_PORT" },
			tags: { type: "string", multiple: true, delimiter: "," },
			count: { type: "number" },
		})
		.args({ name: "source", type: "string" })
		.args({ name: "target", type: "string", default: "tgt" })
		.extend(recorder)
		.action(() => {});
	return { app, seen };
}

function deferringApp() {
	const seen: Array<unknown> = [];
	const errors: Array<unknown> = [];
	const actions: Array<string> = [];
	const port = { type: "number", default: 3000, env: "PORT" } as const;
	const gate = defineExtension("gate")
		.flags({ stop: { type: "boolean", recursive: true } })
		.preRun((ctx) => {
			const parsed: CommandValues = ctx.flags;
			seen.push(parsed.port);
		})
		.handle("stop", () => {})
		.onError((error) => void errors.push(error));
	const app = new Crust("cli")
		.flags({ port, mode: { type: "string", choices: ["fast", "safe"] } })
		.args({ name: "count", type: "number" })
		.extend(gate)
		.add(defineCommand("serve", (c) => c.flags({ port }).action(() => void actions.push("serve"))))
		.action(() => void actions.push("root"));
	async function execute(argv: Array<string>) {
		const stderr: Array<string> = [];
		const exitCode = await app.execute({
			argv,
			io: { stdout: { write() {} }, stderr: lineSink(stderr) },
		});
		return { exitCode, stderr: stderr.join("\n") };
	}
	return { execute, seen, errors, actions };
}

describe("Extension named hooks", () => {
	it("runs post-run hooks LIFO for completed, failed, and handled invocations", async () => {
		const outcomes: Array<string> = [];
		const first = defineExtension("first").postRun((_ctx, outcome) => {
			outcomes.push(`first:${outcome.status}`);
		});
		const second = defineExtension("second").postRun((_ctx, outcome) => {
			outcomes.push(`second:${outcome.status}`);
		});

		await unwrap(
			runApp(
				new Crust("cli").extend(first, second).action(() => {}),
				[],
			),
		);
		expect(outcomes).toEqual(["second:completed", "first:completed"]);

		outcomes.length = 0;
		await expect(
			unwrap(
				runApp(
					new Crust("cli").extend(first, second).action(() => {
						throw new Error("boom");
					}),
					[],
				),
			),
		).rejects.toThrow("boom");
		expect(outcomes).toEqual(["second:failed", "first:failed"]);

		outcomes.length = 0;
		const gate = defineExtension("gate")
			.flags({ stop: { type: "boolean" } })
			.handle("stop", () => {});
		await unwrap(
			runApp(
				new Crust("cli").extend(first, gate, second).action(() => {}),
				[],
				{ flags: { stop: true } },
			),
		);
		expect(outcomes).toEqual(["second:handled", "first:handled"]);
	});

	it("passes the action's awaited result to postRun for run() and execute()", async () => {
		const outcomes: Array<unknown> = [];
		const observer = defineExtension("observer").postRun(
			(_ctx, outcome) => void outcomes.push(outcome),
		);
		const app = new Crust("cli").extend(observer).action(async () => ({ id: 7 }));

		await unwrap(runApp(app, []));
		expect(await app.execute({ argv: [] })).toBe(0);
		await unwrap(runApp(new Crust("cli").extend(observer), []));

		expect(outcomes).toEqual([
			{ status: "completed", result: { id: 7 } },
			{ status: "completed", result: { id: 7 } },
			{ status: "completed", result: undefined },
		]);
		expect(outcomes[2]).toHaveProperty("result");
		expect(Object.isFrozen(outcomes[0])).toBe(true);
	});

	it("runs the functions preRun hooks return after every preRun, in .extend() order, before validation", async () => {
		const order: Array<string> = [];
		const asking = (id: string) =>
			defineExtension(id).preRun((ctx) => {
				order.push(`check ${id}`);
				return () => {
					order.push(`after ${id}`);
					bindInput(ctx, { flags: { name: id } });
				};
			});
		const check = defineExtension("check").preRun(({ sources }) => {
			order.push(`check name=${String(sources.flags.name)}`);
		});
		const stdoutLines: Array<string> = [];
		const app = new Crust("cli")
			.flags({ name: { type: "string", required: true } })
			.extend(asking("a"), check, asking("b"))
			.action(({ flags, stdout }) => stdout(flags.name));

		expect(await app.execute({ argv: [], io: { stdout: lineSink(stdoutLines) } })).toBe(0);
		expect(stdoutLines).toEqual(["b"]);
		expect(order).toEqual(["check a", "check name=undefined", "check b", "after a", "after b"]);
	});

	it("runs no returned function when a preRun throws", async () => {
		const order: Array<string> = [];
		const asking = defineExtension("asking").preRun(() => () => void order.push("asked"));
		const gate = defineExtension("gate").preRun(() => {
			throw new Error("not logged in");
		});
		const app = new Crust("cli").extend(asking, gate).action(() => void order.push("action"));

		expect(await runApp(app, [])).toMatchObject({
			status: "failed",
			error: { message: "not logged in" },
		});
		expect(order).toEqual([]);
	});

	describe("bindInput", () => {
		let originalExitCode: typeof process.exitCode;

		beforeEach(() => {
			originalExitCode = process.exitCode;
		});

		afterEach(() => {
			vi.unstubAllEnvs();
			process.exitCode = originalExitCode ?? 0;
		});

		it("lets argv-explicit flags win, even when equal to the default or negated", async () => {
			const { execute, received } = bindingApp({
				flags: { name: "json", verbose: true, port: 1 },
			});
			expect(await execute(["--name", "dflt", "--no-verbose"])).toEqual({
				exitCode: 0,
				stderr: "",
			});
			expect(received).toEqual([
				{
					args: { source: undefined, target: "out" },
					flags: { name: "dflt", port: 1, verbose: false, tags: undefined },
				},
			]);
		});

		it("replaces environment values and defaults with structured values", async () => {
			vi.stubEnv("BIND_PORT", "9000");
			const { execute, preRunSeen, received } = bindingApp({
				args: { source: "a", target: "b" },
				flags: { name: "json", port: 1, tags: ["x"] },
			});
			expect(await execute([])).toEqual({ exitCode: 0, stderr: "" });
			const bound = {
				args: { source: "a", target: "b" },
				flags: { name: "json", port: 1, verbose: false, tags: ["x"] },
			};
			// ctx.args/ctx.flags reflect the bound values for later hooks.
			expect(preRunSeen).toEqual([bound]);
			expect(received).toEqual([bound]);
		});

		it("lets a structured value replace an invalid environment value", async () => {
			vi.stubEnv("BIND_PORT", "abc");
			const { execute, received } = bindingApp({ flags: { port: 1 } });
			expect(await execute([])).toEqual({ exitCode: 0, stderr: "" });
			expect(received).toMatchObject([{ flags: { port: 1 } }]);
		});

		it('keeps an explicit `--tags ""` as an empty list over a bound value', async () => {
			const { execute, received } = bindingApp({ flags: { tags: ["x"] } });
			expect(await execute(["--tags", ""])).toEqual({ exitCode: 0, stderr: "" });
			expect(received).toMatchObject([{ flags: { tags: [] } }]);
		});

		it("never converts a structured value that argv overrides", async () => {
			const { execute, received } = bindingApp({
				args: { source: 1 },
				flags: { port: "not a number", verbose: "yes" },
			});
			expect(await execute(["src", "--port", "80", "--verbose"])).toEqual({
				exitCode: 0,
				stderr: "",
			});
			expect(received).toMatchObject([
				{ args: { source: "src" }, flags: { port: 80, verbose: true } },
			]);
		});

		it("binds later positionals from structured input after argv-explicit ones", async () => {
			const { execute, received } = bindingApp({ args: { source: "json", target: "dest" } });
			expect(await execute(["src"])).toEqual({ exitCode: 0, stderr: "" });
			expect(await execute(["--", "src", "dst"])).toEqual({ exitCode: 0, stderr: "" });
			expect(received).toMatchObject([
				{ args: { source: "src", target: "dest" } },
				{ args: { source: "src", target: "dst" } },
			]);
		});

		it("adds each call to the earlier ones, and a key bound again takes the later value", async () => {
			const { execute, received } = bindingApp(
				{ args: { source: "first" }, flags: { name: "first", port: 1 } },
				{ args: { target: "second" }, flags: { name: "second" } },
			);
			expect(await execute([])).toEqual({ exitCode: 0, stderr: "" });
			expect(received).toMatchObject([
				{ args: { source: "first", target: "second" }, flags: { name: "second", port: 1 } },
			]);
		});

		it("never re-resolves defaults it does not replace", async () => {
			const calls: Array<string> = [];
			const strict = (raw: string) => {
				calls.push(raw);
				if (raw === "bad") {
					throw new Error("rejected");
				}
				return raw;
			};
			const app = new Crust("cli")
				.flags({
					mode: { type: "string", default: "bad", parse: strict },
					level: { type: "string", default: "low", parse: strict },
					other: { type: "string" },
				})
				.args({ name: "source", type: "string", default: "here", parse: strict })
				.extend(
					defineExtension("binder").preRun((ctx) => bindInput(ctx, { flags: { other: "x" } })),
				)
				.action(() => {});
			expect(await app.execute({ argv: ["--mode", "good"], io: { stderr: { write() {} } } })).toBe(
				0,
			);
			// One parse each from argv binding: the argv value and the two untouched defaults.
			expect(calls.toSorted()).toEqual(["good", "here", "low"]);
		});

		it("keeps typed run() positionals that precede a replaced one", async () => {
			const { app, received } = bindingApp({ args: { target: "new" } });
			await unwrap(runApp(app, [], { args: { source: "src", target: "old" } }));
			expect(received).toMatchObject([{ args: { source: "src", target: "new" } }]);
		});

		it("rejects a structured positional after one nothing supplied", async () => {
			const gap = {
				code: "PARSE",
				message: "Argument <target> cannot be provided after omitted argument <source>",
			};
			const { app, execute, received } = bindingApp({ args: { target: "new" } });
			expect(await execute([])).toEqual({ exitCode: 2, stderr: `Error: ${gap.message}` });
			await expect(runApp(app, [])).resolves.toMatchObject({ status: "failed", error: gap });
			expect(received).toEqual([]);
		});

		it("replaces typed run() input, which has no argv-explicit values", async () => {
			const { app, received } = bindingApp({ flags: { name: "json" }, args: { source: "json" } });
			await unwrap(
				runApp(app, [], { args: { source: "typed" }, flags: { name: "typed", port: 2 } }),
			);
			expect(received).toMatchObject([
				{ args: { source: "json" }, flags: { name: "json", port: 2 } },
			]);
		});

		it("validates the bound values", async () => {
			const regions: Array<unknown> = [];
			const app = (input: RunInputPayload) =>
				new Crust("cli")
					.flags({ region: { type: "string", required: true } })
					.extend(defineExtension("binder").preRun((ctx) => bindInput(ctx, input)))
					.action(({ flags }) => void regions.push(flags.region));
			const stderr: Array<string> = [];
			const io = { stdout: { write() {} }, stderr: lineSink(stderr) };
			expect(await app({ flags: { region: "eu" } }).execute({ argv: [], io })).toBe(0);
			expect(await app({}).execute({ argv: [], io })).toBe(2);
			expect(regions).toEqual(["eu"]);
			expect(stderr).toEqual(['Error: Missing required flag "--region"']);
		});

		it.each(["setup", "preRun"] as const)(
			"routes a PARSE error from bindInput in %s through onError and postRun",
			async (hook) => {
				const errors: Array<unknown> = [];
				const outcomes: Array<unknown> = [];
				const extension = defineExtension("binder");
				const binder = extension[hook]((ctx) => bindInput(ctx, { flags: { port: "abc" } }))
					.postRun((_ctx, outcome) => void outcomes.push(outcome.status))
					.onError((error) => void errors.push(error));
				const actions: Array<string> = [];
				const app = new Crust("cli")
					.flags({ port: { type: "number" } })
					.extend(binder)
					.action(() => void actions.push("ran"));
				const stderr: Array<string> = [];
				expect(await app.execute({ argv: [], io: { stderr: lineSink(stderr) } })).toBe(2);
				expect(errors).toEqual([expect.objectContaining({ code: "PARSE" })]);
				expect(stderr.join("\n")).toContain("Expected a number for --port.");
				expect(outcomes).toEqual(["failed"]);
				expect(actions).toEqual([]);
			},
		);

		it("shows values bound in setup to every preRun and never lets them select a flag handler", async () => {
			const order: Array<string> = [];
			const gate = defineExtension("gate")
				.flags({ stop: { type: "boolean" } })
				.handle("stop", () => void order.push("stop"))
				.preRun(({ flags }) => void order.push(`preRun stop=${flags.stop}`));
			const binder = defineExtension("binder").setup((ctx) =>
				bindInput(ctx, { flags: { stop: true } }),
			);
			const app = new Crust("cli")
				.extend(gate, binder)
				.action(({ flags }) => void order.push(`action stop=${flags.stop}`));
			await unwrap(runApp(app, []));
			expect(order).toEqual(["preRun stop=true", "action stop=true"]);
		});

		it("keeps what two Extensions bind, whatever the order", async () => {
			const first = bindingExtension("first", { args: { source: "a" }, flags: { name: "json" } });
			const second = bindingExtension("second", { flags: { port: 1 } });
			const app = (...extensions: Array<typeof first>) =>
				new Crust("cli")
					.flags({ name: { type: "string" }, port: { type: "number" } })
					.args({ name: "source", type: "string" }, { name: "target", type: "string" })
					.extend(...extensions)
					.action(({ args, flags }) => ({ args, flags }));
			const both = { args: { source: "a" }, flags: { name: "json", port: 1 } };
			expect(await runApp(app(first, second), [])).toMatchObject({ result: both });
			expect(await runApp(app(second, first), [])).toMatchObject({ result: both });
		});

		it("rejects binding to a copied hook context instead of silently ignoring the input", async () => {
			const binder = defineExtension("copy").setup((ctx) => {
				bindInput({ ...ctx }, { flags: { port: 42 } });
			});
			const app = new Crust("cli").flags({ port: { type: "number" } }).extend(binder);
			expect(await runApp(app, [])).toMatchObject({
				status: "failed",
				error: expect.any(TypeError),
			});
		});

		it("gives the routing-failure onError context a no-op bindInput", async () => {
			let flags: unknown;
			const renderer = defineExtension("renderer").onError((_error, ctx) => {
				bindInput(ctx, { flags: { anything: true } });
				flags = ctx.flags;
				return () => {};
			});
			const app = new Crust("cli")
				.extend(renderer)
				.add(defineCommand("known", (cmd) => cmd.action(() => {})));
			expect(await app.execute({ argv: ["nope"] })).toBe(2);
			expect(flags).toEqual({});
		});
	});

	describe("bindText", () => {
		/** An app whose `preRun` binds `text`; its action records what it receives. */
		function textApp(text: Text, bind: "bindText" | "bindInput" = "bindText") {
			const received: Array<unknown> = [];
			const app = new Crust("cli")
				.flags({
					port: { type: "number" },
					origin: { type: "url" },
					out: { type: "path" },
					size: { type: "string", parse: megabytes },
					mode: { type: "string", choices: ["fast", "safe"] },
					force: { type: "boolean" },
					tags: { type: "string", multiple: true, delimiter: "," },
					verbose: { type: "count", short: "v" },
				})
				.args({ name: "count", type: "integer" }, { name: "files", type: "path", variadic: true })
				.extend(
					defineExtension("text").preRun((ctx) =>
						bind === "bindText" ? bindText(ctx, text) : bindInput(ctx, text),
					),
				)
				.action(({ args, flags }) => void received.push({ args, flags }));
			async function execute(argv: Array<string>) {
				const stderr: Array<string> = [];
				const exitCode = await app.execute({
					argv,
					io: { stdout: { write() {} }, stderr: lineSink(stderr) },
				});
				return { exitCode, stderr: stderr.join("\n") };
			}
			return { execute, received };
		}

		it("converts text as the same words on the command line: type, parse, and delimiter", async () => {
			const fromArgv = textApp({});
			const argv = ["3", "a.txt", "~/b.txt", "--port", "8080", "--origin", "https://x.dev/a"];
			argv.push(
				"--out",
				"dist",
				"--size",
				"10m",
				"--mode",
				"safe",
				"--force",
				"--tags",
				"a,b",
				"--tags",
				"c",
			);
			expect(await fromArgv.execute(argv)).toEqual({ exitCode: 0, stderr: "" });
			const fromText = textApp({
				args: { count: "3", files: ["a.txt", "~/b.txt"] },
				flags: {
					port: "8080",
					origin: "https://x.dev/a",
					out: "dist",
					size: "10m",
					mode: "safe",
					force: "yes",
					tags: ["a,b", "c"],
				},
			});
			expect(await fromText.execute([])).toEqual({ exitCode: 0, stderr: "" });
			expect(fromText.received).toEqual(fromArgv.received);
			const { homedir } = process.getBuiltinModule("node:os");
			const pathModule = process.getBuiltinModule("node:path");
			expect(fromText.received).toEqual([
				{
					args: {
						count: 3,
						files: [pathModule.resolve("a.txt"), pathModule.join(homedir(), "b.txt")],
					},
					flags: {
						port: 8080,
						origin: new URL("https://x.dev/a"),
						out: pathModule.resolve("dist"),
						size: 10 * 1024 * 1024,
						mode: "safe",
						force: true,
						tags: ["a", "b", "c"],
						verbose: 0,
					},
				},
			]);
		});

		it.each([
			[["--port", "80x"], { flags: { port: "80x" } }],
			[["--origin", "x.dev"], { flags: { origin: "x.dev" } }],
			[["--size", "10"], { flags: { size: "10" } }],
			[["--mode", "slow"], { flags: { mode: "slow" } }],
			[["1.5"], { args: { count: "1.5" } }],
		] satisfies Array<[Array<string>, Text]>)(
			"fails %j with the command line's own error",
			async (argv, text) => {
				const fromArgv = await textApp({}).execute(argv);
				expect(fromArgv.exitCode).toBe(2);
				expect(await textApp(text).execute([])).toEqual(fromArgv);
			},
		);

		it("reads a list the delimiter leaves empty as an empty list, as argv does", async () => {
			const optional = await executeWithText({}, ["--tags", ","], false);
			expect(optional).toEqual({ exitCode: 0, stdout: "[]", stderr: "" });
			expect(await executeWithText({ flags: { tags: [","] } }, [], false)).toEqual(optional);
			expect(await executeWithText({ flags: { tags: [] } }, [], false)).toEqual(optional);
			const fromArgv = await executeWithText({}, ["--tags", ","], true);
			expect(fromArgv.exitCode).toBe(2);
			expect(fromArgv.stderr).toContain('Missing required flag "--tags"');
			expect(await executeWithText({ flags: { tags: [","] } }, [], true)).toEqual(fromArgv);
		});

		it("does not suggest a command-line spelling for text that starts with =", async () => {
			expect(await textApp({ flags: { port: "=5x" } }).execute([])).toEqual({
				exitCode: 2,
				stderr: "Error: Expected a number for --port.",
			});
		});

		it("never converts text for a value argv gave, and reports a bound value as bound", async () => {
			const sources: Array<unknown> = [];
			const app = new Crust("cli")
				.flags({ port: { type: "number" }, host: { type: "string" } })
				.extend(
					defineExtension("text").preRun((ctx) => {
						bindText(ctx, { flags: { port: "not a number", host: "example.com" } });
						sources.push(ctx.sources.flags);
					}),
				)
				.action(({ flags }) => flags);
			expect(await app.execute({ argv: ["--port", "80"], io: { stdout: { write() {} } } })).toBe(0);
			expect(sources).toEqual([{ port: "argv", host: "bound" }]);
		});

		it("adds to what bindInput bound", async () => {
			const app = new Crust("cli")
				.flags({ port: { type: "number" }, host: { type: "string" } })
				.extend(
					defineExtension("typed").setup((ctx) => bindInput(ctx, { flags: { port: 80 } })),
					defineExtension("text").preRun((ctx) =>
						bindText(ctx, { flags: { host: "example.com" } }),
					),
				)
				.action(({ flags }) => flags);
			expect(await runApp(app, [])).toMatchObject({ result: { port: 80, host: "example.com" } });
		});

		it("refuses a count flag, which has no text form, and a word where a list belongs", async () => {
			expect(await textApp({ flags: { verbose: "3" } }).execute([])).toEqual({
				exitCode: 2,
				stderr: 'Error: Flag "--verbose" has no text form; bind it with bindInput.',
			});
			expect(await textApp({ flags: { tags: "a" } }).execute([])).toEqual({
				exitCode: 2,
				stderr: "Error: Expected an occurrence array for --tags",
			});
		});

		it("validates Standard Schemas before committing when { validate: true } is set", async () => {
			const min3: StandardSchema<string, string> = {
				"~standard": {
					version: 1,
					vendor: "test",
					validate: async (value) =>
						typeof value === "string" && value.length >= 3
							? { value }
							: { issues: [{ message: "at least 3 chars" }] },
				},
			};
			const seen: Array<unknown> = [];
			const app = new Crust("cli")
				.flags({ name: { type: "string", schema: min3 } })
				.extend(
					defineExtension("validate-text").preRun(async (ctx) => {
						await expect(
							bindText(ctx, { flags: { name: "ab" } }, { validate: true }),
						).rejects.toMatchObject({
							code: "VALIDATION",
							details: { issues: [{ path: "flags.name", message: "at least 3 chars" }] },
						});
						// Rejected schema validation leaves the bound state untouched.
						seen.push({ ...ctx.flags }, ctx.sources.flags.name);
						await bindText(ctx, { flags: { name: "abc" } }, { validate: true });
						seen.push({ ...ctx.flags }, ctx.sources.flags.name);
					}),
				)
				.action(({ flags }) => flags.name);
			expect(await runApp(app, [])).toMatchObject({ status: "completed", result: "abc" });
			expect(seen).toEqual([{ name: undefined }, undefined, { name: "abc" }, "bound"]);
		});

		it("with { validate: true }, refuses a value whose schema fails with an empty issues list", async () => {
			const failing: StandardSchema<string, string> = {
				"~standard": { version: 1, vendor: "test", validate: () => ({ issues: [] }) },
			};
			const sources: Array<unknown> = [];
			const app = new Crust("cli")
				.flags({ name: { type: "string", schema: failing } })
				.extend(
					defineExtension("validate-text").preRun(async (ctx) => {
						await expect(
							bindText(ctx, { flags: { name: "x" } }, { validate: true }),
						).rejects.toMatchObject({
							code: "VALIDATION",
							details: { issues: [{ path: "flags.name", message: "Validation failed" }] },
						});
						sources.push(ctx.sources.flags.name);
					}),
				)
				.action(() => {});
			await runApp(app, []);
			expect(sources).toEqual([undefined]);
		});

		it("keeps every binding made while a validated bindText waits", async () => {
			const app = new Crust("cli")
				.flags({ a: { type: "string" }, b: { type: "string" }, c: { type: "string" } })
				.extend(
					defineExtension("overlap").preRun(async (ctx) => {
						const pending = Promise.all([
							bindText(ctx, { flags: { a: "one" } }, { validate: true }),
							bindText(ctx, { flags: { b: "two" } }, { validate: true }),
						]);
						bindInput(ctx, { flags: { c: "three" } });
						await pending;
					}),
				)
				.action(({ flags }) => flags);
			expect(await runApp(app, [])).toMatchObject({ result: { a: "one", b: "two", c: "three" } });
		});

		it("with { validate: true }, checks only the keys argv did not give, an omitted one included", async () => {
			const min3: StandardSchema<string, string> = {
				"~standard": {
					version: 1,
					vendor: "test",
					validate: async (value) =>
						typeof value === "string" && value.length >= 3
							? { value }
							: { issues: [{ message: "at least 3 chars" }] },
				},
			};
			const outcomes: Array<unknown> = [];
			const app = new Crust("cli")
				.flags({
					name: { type: "string", schema: min3 },
					owner: { type: "string", schema: min3 },
				})
				.extend(
					defineExtension("validate-text").preRun(async (ctx) => {
						// argv gave `name`: the bind drops the key, so its value keeps its usual check.
						await bindText(ctx, { flags: { name: "valid" } }, { validate: true });
						outcomes.push({ ...ctx.flags });
						await bindText(ctx, { flags: { owner: undefined } }, { validate: true }).catch(
							(error: unknown) => outcomes.push(error),
						);
						outcomes.push(ctx.sources.flags.owner);
					}),
				)
				.action(() => {});
			const stderr: Array<string> = [];
			const exitCode = await app.execute({
				argv: ["--name", "no"],
				io: { stderr: { write: (text) => void stderr.push(String(text)) } },
			});
			expect(outcomes).toMatchObject([
				{ name: "no" },
				{ code: "VALIDATION", details: { issues: [{ path: "flags.owner" }] } },
				undefined,
			]);
			expect(exitCode).toBe(2);
			expect(stderr.join("")).toContain("flags.name: at least 3 chars");
		});

		it("with { validate: true }, converts the text once, as it was when called", async () => {
			let parses = 0;
			const app = new Crust("cli")
				.flags({
					id: {
						type: "string",
						parse: (raw) => {
							parses += 1;
							return raw.toUpperCase();
						},
					},
					other: { type: "string" },
				})
				.extend(
					defineExtension("once").preRun(async (ctx) => {
						const flags = { id: "checked" };
						const pending = bindText(ctx, { flags }, { validate: true });
						flags.id = "changed";
						// Another binding meanwhile, so the bind lands on a later state.
						bindInput(ctx, { flags: { other: "x" } });
						await pending;
					}),
				)
				.action(({ flags }) => flags);
			expect(await runApp(app, [])).toMatchObject({ result: { id: "CHECKED", other: "x" } });
			expect(parses).toBe(1);
		});
	});

	describe("defaults", () => {
		it("rejects stored values supplied after the defaults phase", async () => {
			const extension = defineExtension("late")
				.defaults(() => {})
				.preRun((ctx) => bindDefaults(ctx, { flags: { region: "eu" } }));
			expect(await runApp(defaultsApp(extension).app, [])).toMatchObject({
				status: "failed",
				error: expect.any(TypeError),
			});
		});

		it("supplies values by name as text: a number or boolean as its text, a list for a repeatable flag", async () => {
			const { app } = defaultsApp(
				supplying("last-used", {
					args: { service: "api" },
					flags: { region: "eu", replicas: 3, force: true, tags: ["a", "b"], label: undefined },
				}),
			);
			expect(await runApp(app, [])).toMatchObject({
				status: "completed",
				result: {
					args: { service: "api" },
					flags: { region: "eu", replicas: 3, force: true, tags: ["a", "b"], label: undefined },
					sources: {
						args: { service: "bound" },
						flags: { region: "bound", replicas: "bound", force: "bound", tags: "bound" },
					},
				},
			});
		});

		it("keeps only what the command takes and the run left without a value or with its default", async () => {
			const { execute, app } = defaultsApp(
				supplying("stored", {
					args: { service: "api", other: "x" },
					// Bad values for flags the run gives: dropped before conversion, so they cannot fail.
					flags: { region: "", replicas: "many", force: "maybe", unknown: "x" },
				}),
			);
			vi.stubEnv("DEFAULTS_REGION", "us");
			try {
				expect(await execute(["web", "--replicas", "2", "--force"])).toMatchObject({
					exitCode: 0,
					stderr: "",
				});
			} finally {
				vi.unstubAllEnvs();
			}
			// A default is no value given: the stored value replaces it.
			const typed = { args: { service: "web" }, flags: { region: "us", force: false } };
			expect(await runApp(app, [], typed)).toMatchObject({
				status: "failed",
				error: { code: "PARSE", message: "Expected a number for --replicas." },
			});
			expect(
				await runApp(app, [], {
					args: { service: "web" },
					flags: { region: "us", replicas: 2, force: false },
				}),
			).toMatchObject({
				result: {
					args: { service: "web" },
					flags: { region: "us", replicas: 2, force: false },
					sources: { args: { service: "run" }, flags: { region: "run", replicas: "run" } },
				},
			});
		});

		it("runs once per Extension, after every setup and before every preRun, only when the action will", async () => {
			const order: Array<string> = [];
			const gate = defineExtension("gate").preRun(() => void order.push("preRun"));
			const source = (id: string) =>
				defineExtension(id).defaults(() => void order.push(`defaults ${id}`));
			const configure = defineExtension("configure")
				.flags({ info: { type: "boolean" } })
				.handle("info", () => void order.push("info"))
				.setup(() => void order.push("setup"));
			const app = new Crust("cli")
				.extend(gate, source("a"), configure, source("b"))
				.action(() => void order.push("action"));
			await unwrap(runApp(app, []));
			expect(order).toEqual(["setup", "defaults a", "defaults b", "preRun", "action"]);

			order.length = 0;
			await unwrap(runApp(app, [], { flags: { info: true } }));
			expect(order).toEqual(["setup", "info"]);

			order.length = 0;
			const fallback = defineExtension("fallback").noAction(() => void order.push("noAction"));
			await unwrap(runApp(new Crust("cli").extend(source("a"), fallback), []));
			expect(order).toEqual(["noAction"]);
		});

		it("fills two positionals from two Extensions, whichever is listed first", async () => {
			const source = supplying("source", { args: { src: "a.txt" } });
			const target = supplying("target", { args: { dst: "b.txt" } });
			for (const extensions of [
				[source, target],
				[target, source],
			]) {
				const app = new Crust("copy")
					.args({ name: "src", type: "string" }, { name: "dst", type: "string" })
					.extend(...extensions)
					.action(({ args }) => args);
				expect(await runApp(app, [])).toMatchObject({
					status: "completed",
					result: { src: "a.txt", dst: "b.txt" },
				});
			}
			// A positional after an omitted one is still refused.
			const gap = new Crust("copy")
				.args({ name: "src", type: "string" }, { name: "dst", type: "string" })
				.extend(target)
				.action(({ args }) => args);
			expect(await runApp(gap, [])).toMatchObject({ status: "failed" });
		});

		it("keeps a positional a later hook binds itself, whichever is listed first", async () => {
			const stored = supplying("stored", { args: { src: "stored" } });
			const direct = defineExtension("direct").defaults((ctx) => {
				bindText(ctx, { args: { src: "direct" } });
			});
			for (const extensions of [
				[stored, direct],
				[direct, stored],
			]) {
				const app = new Crust("copy")
					.args({ name: "src", type: "string" })
					.extend(...extensions)
					.action(({ args }) => args);
				expect(await runApp(app, [])).toMatchObject({ result: { src: "direct" } });
			}
		});

		it("keeps the first listed of two Extensions that supply one value", async () => {
			const profile = supplying("profile", { flags: { region: "eu", label: "profile" } });
			const lastUsed = supplying("last-used", { flags: { region: "ap", replicas: 5 } });
			expect(await runApp(defaultsApp(profile, lastUsed).app, [])).toMatchObject({
				result: { flags: { region: "eu", label: "profile", replicas: 5 } },
			});
			expect(await runApp(defaultsApp(lastUsed, profile).app, [])).toMatchObject({
				result: { flags: { region: "ap", label: "profile", replicas: 5 } },
			});
		});

		it("lets a value bound in setup win, whatever the .extend() order", async () => {
			const input = defineExtension("input").setup((ctx) =>
				bindInput(ctx, { flags: { region: "us" } }),
			);
			const stored = supplying("stored", { flags: { region: "eu", label: "stored" } });
			const expected = { result: { flags: { region: "us", label: "stored" } } };
			expect(await runApp(defaultsApp(input, stored).app, [])).toMatchObject(expected);
			expect(await runApp(defaultsApp(stored, input).app, [])).toMatchObject(expected);
		});

		it("names its hints in the error for a required value that is still missing", async () => {
			const hinting = supplying("stored", {
				hints: {
					args: { target: "choose a profile" },
					flags: { server: 'set "server" in cli.json' },
				},
			});
			// Erased: typed `run()` refuses to compile without the required argument a hook may supply.
			const app = (...extensions: Array<ReturnType<typeof supplying>>): AnyCrust =>
				new Crust("cli")
					.flags({ server: { type: "string", env: "HINTS_SERVER", required: true } })
					.args({ name: "target", type: "string", required: true })
					.extend(...extensions)
					.action(({ args, flags }) => `${args.target} ${flags.server}`);
			const message =
				'Missing required flag "--server". You can also:\n  - set environment variable HINTS_SERVER\n  - set "server" in cli.json';
			const stderr: Array<string> = [];
			const io = { stdout: lineSink([]), stderr: lineSink(stderr) };
			expect(await app(hinting).execute({ argv: ["prod"], io })).toBe(2);
			expect(stderr.join("\n")).toBe(`Error: ${message}`);
			expect(await runApp(app(hinting), [], { args: { target: "prod" } })).toMatchObject({
				status: "failed",
				error: { code: "VALIDATION", message },
			});
			expect(await runApp(app(hinting), [])).toMatchObject({
				error: { message: 'Missing required argument "<target>". You can also choose a profile' },
			});
			// An empty list that was given is not filled by a stored value, so no place is named.
			const files: AnyCrust = new Crust("cli")
				.args({ name: "files", type: "string", variadic: true, required: true })
				.extend(supplying("stored", { hints: { args: { files: "choose a profile" } } }))
				.action(() => {});
			expect(await runApp(files, [])).toMatchObject({
				error: { message: 'Missing required argument "<files>". You can also choose a profile' },
			});
			expect(await runApp(files, [], { args: { files: [] } })).toMatchObject({
				error: { message: 'Missing required argument "<files>"' },
			});
			// A hint is not a value: a later hook that supplies it leaves nothing missing.
			const later = supplying("later", { args: { target: "prod" }, flags: { server: "s" } });
			expect(await runApp(app(hinting, later), [])).toMatchObject({
				status: "completed",
				result: "prod s",
			});
		});
	});

	describe("sources", () => {
		afterEach(() => vi.unstubAllEnvs());

		it("reports argv, env, and default by canonical name and omits names without a value", async () => {
			vi.stubEnv("SOURCES_PORT", "9000");
			const { app, seen } = recordingApp();
			const argv = ["a", "-V", "--no-color", "--tags", "", "--", "--b"];
			expect(await app.execute({ argv, io: { stdout: { write() {} } } })).toBe(0);
			expect(seen[0]).toEqual({
				args: { source: "argv", target: "argv" },
				flags: { name: "default", verbose: "argv", color: "argv", port: "env", tags: "argv" },
			});
			expect(Object.isFrozen(seen[0])).toBe(true);
			expect(Object.isFrozen(seen[0]?.flags)).toBe(true);
		});

		it("reports typed run() input as run", async () => {
			vi.stubEnv("SOURCES_PORT", "9000");
			const { app, seen } = recordingApp();
			await unwrap(runApp(app, [], { args: { source: "a" }, flags: { verbose: true, port: 1 } }));
			expect(seen[0]).toEqual({
				args: { source: "run", target: "default" },
				flags: { name: "default", verbose: "run", port: "run" },
			});
		});

		it("reads bound keys live, and a later bindInput keeps keys it leaves out", async () => {
			vi.stubEnv("SOURCES_PORT", "9000");
			const { app, seen } = recordingApp((ctx) => {
				bindInput(ctx, { args: { source: "x" }, flags: { name: "a", port: 1 } });
				seen.push(ctx.sources);
				bindInput(ctx, { flags: { name: "b", verbose: true } });
			});
			expect(await app.execute({ argv: ["-V"] })).toBe(0);
			const original = {
				args: { target: "default" },
				flags: { name: "default", verbose: "argv", port: "env" },
			};
			expect(seen).toEqual([
				original,
				{
					args: { source: "bound", target: "default" },
					flags: { name: "bound", verbose: "argv", port: "bound" },
				},
				// argv still wins for verbose; port and source stay bound.
				{
					args: { source: "bound", target: "default" },
					flags: { name: "bound", verbose: "argv", port: "bound" },
				},
			]);
		});

		it("reports an empty variadic or multiple-flag array as given under run() and bindInput", async () => {
			const empty = { args: { files: [] }, flags: { tags: [], labels: [] } };
			const seen: Array<ExtensionContext["sources"]> = [];
			const received: Array<unknown> = [];
			const app = (bind: boolean) =>
				new Crust("cli")
					.flags({
						tags: { type: "string", multiple: true, default: ["d"] },
						labels: { type: "string", multiple: true },
					})
					.args({ name: "files", type: "string", variadic: true })
					.extend(
						defineExtension("recorder")
							.setup((ctx) => {
								if (bind) {
									bindInput(ctx, empty);
								}
							})
							.preRun((ctx) => void seen.push(ctx.sources)),
					)
					.action(({ args, flags }) => void received.push({ args, flags }));
			await unwrap(runApp(app(false), [], empty));
			expect(await app(true).execute({ argv: [] })).toBe(0);
			expect(seen).toEqual([
				{ args: { files: "run" }, flags: { tags: "run", labels: "run" } },
				{ args: { files: "bound" }, flags: { tags: "bound", labels: "bound" } },
			]);
			// The default does not apply: `[]` is an empty list.
			expect(received).toEqual([empty, empty]);
		});

		it("names what argv gave in the onError context after an argv syntax failure", async () => {
			const { app, seen } = recordingApp();
			await app.execute({
				argv: ["-V", "--nope", "--port", "8080"],
				io: { stderr: { write() {} } },
			});
			// Neither the default of `name` nor an environment value: only what argv gave.
			expect(seen).toEqual([{ args: {}, flags: { verbose: "argv", port: "argv" } }]);
			expect(seen[0]?.flags.constructor).toBeUndefined();
		});

		it("reads undefined for an unset name Object.prototype has, before and after bindInput", async () => {
			const seen: Array<unknown> = [];
			// A `string` key reads the record; a literal one reads what TypeScript knows of `Object.prototype`.
			const flagName: string = "constructor";
			const argName: string = "toString";
			const app = new Crust("cli")
				.flags({ constructor: { type: "string" }, host: { type: "string" } })
				.args({ name: "toString", type: "string" })
				.extend(
					defineExtension("recorder")
						.setup((ctx) => {
							seen.push(ctx.sources.flags[flagName], ctx.sources.args[argName]);
							bindInput(ctx, { flags: { host: "example.com" } });
						})
						.preRun(
							(ctx) => void seen.push(ctx.sources.flags[flagName], ctx.sources.args[argName]),
						),
				)
				.action(() => {});
			expect(await app.execute({ argv: [] })).toBe(0);
			expect(seen).toEqual([undefined, undefined, undefined, undefined]);
		});
	});

	it("reports the handling Extension and exposes parsed snapshots before validation", async () => {
		let outcomeBy = "";
		let seenPort: unknown;
		const gate = defineExtension("gate")
			.flags({ stop: { type: "boolean" } })
			.handle("stop", (ctx) => {
				const parsed: CommandValues = ctx.flags;
				seenPort = parsed.port;
			})
			.postRun((_ctx, outcome) => {
				outcomeBy = outcome.status === "handled" ? outcome.by : "";
			});
		await unwrap(
			runApp(
				new Crust("cli")
					.flags({ port: { type: "number", required: true } })
					.extend(gate)
					.action(() => {}),
				[],
				{ flags: { port: 8080, stop: true } },
			),
		);

		expect(seenPort).toBe(8080);
		expect(outcomeBy).toBe("gate");
	});

	describe("deferred flag and argument value errors", () => {
		let originalExitCode: typeof process.exitCode;

		beforeEach(() => {
			originalExitCode = process.exitCode;
		});

		afterEach(() => {
			vi.unstubAllEnvs();
			process.exitCode = originalExitCode ?? 0;
		});

		it("lets a flag handler win over invalid argv values in any order", async () => {
			const { execute, errors, actions } = deferringApp();
			for (const argv of [
				["--port", "abc", "--stop"],
				["--stop", "--port", "abc"],
				["--mode", "slow", "--stop"],
				["nan", "--stop"],
				["serve", "--port", "abc", "--stop"],
			]) {
				expect(await execute(argv), argv.join(" ")).toEqual({ exitCode: 0, stderr: "" });
			}
			expect(errors).toEqual([]);
			expect(actions).toEqual([]);
		});

		it("lets a flag handler win over an invalid env fallback", async () => {
			vi.stubEnv("PORT", "abc");
			const { execute, actions } = deferringApp();
			expect(await execute(["--stop"])).toEqual({ exitCode: 0, stderr: "" });
			expect(await execute(["serve", "--stop"])).toEqual({ exitCode: 0, stderr: "" });
			expect(actions).toEqual([]);
		});

		it("surfaces the original error after preRun, which sees the invalid flag unset", async () => {
			const cases: Array<[Array<string>, Record<string, string>, string]> = [
				[["--port", "abc"], {}, "Expected a number for --port."],
				[[], { PORT: "abc" }, "Expected a number for --port (from $PORT)."],
				[["serve"], { PORT: "abc" }, "Expected a number for --port (from $PORT)."],
				[["--mode", "slow"], {}, "Invalid value for --mode. Expected one of: fast, safe"],
				[["nan"], {}, "Expected a number for <count>."],
			];
			const { execute, seen, errors, actions } = deferringApp();
			for (const [argv, env, message] of cases) {
				vi.unstubAllEnvs();
				for (const [name, value] of Object.entries(env)) {
					vi.stubEnv(name, value);
				}
				const result = await execute(argv);
				expect(result.exitCode, argv.join(" ")).toBe(2);
				// Core's default renderer still prints the unchanged message.
				expect(result.stderr).toContain(message);
				expect(errors.at(-1)).toBeInstanceOf(CrustError);
				expect(errors.at(-1)).toMatchObject({ code: "PARSE", message });
			}
			expect(seen).toEqual([undefined, undefined, undefined, 3000, 3000]);
			expect(actions).toEqual([]);
		});

		it("shows Extension-owned defaulted flags as unset to setup and postRun", async () => {
			const seen: Array<unknown> = [];
			const owner = defineExtension("owner")
				.flags({ port: { type: "number", default: 3000 } })
				.setup(({ flags }) => void seen.push(["setup", flags.port]))
				.postRun(({ flags }, outcome) => void seen.push(["post", flags.port, outcome.status]));
			const gate = defineExtension("gate")
				.flags({ stop: { type: "boolean" } })
				.handle("stop", () => {});
			const app = new Crust("cli").extend(owner, gate).action(() => void seen.push("action"));
			const io = { stdout: { write() {} }, stderr: { write() {} } };

			expect(await app.execute({ argv: ["--port", "abc", "--stop"], io })).toBe(0);
			expect(await app.execute({ argv: ["--port", "abc"], io })).toBe(2);
			expect(seen).toEqual([
				["setup", undefined],
				["post", undefined, "handled"],
				["setup", undefined],
				["post", undefined, "failed"],
			]);
		});

		it("keeps structural argv errors ahead of preRun", async () => {
			const { execute, seen } = deferringApp();
			expect(await execute(["--port", "--stop"])).toMatchObject({
				exitCode: 2,
				stderr: expect.stringContaining(
					'Missing value for flag "--port"; to pass a value starting with "-", write --port=<value>',
				),
			});
			expect(await execute(["--nope", "--stop"])).toMatchObject({
				exitCode: 2,
				stderr: expect.stringContaining('Unknown flag "--nope"'),
			});
			expect(seen).toEqual([]);
		});
	});

	it("does not run hooks for routing failures and exposes frozen snapshots with injected io", async () => {
		let preRunCalled: boolean;
		const lines: Array<string> = [];
		const probe = defineExtension("probe").preRun((ctx) => {
			preRunCalled = true;
			expect(Object.isFrozen(ctx.rootCommand)).toBe(true);
			expect(Object.isFrozen(ctx.command)).toBe(true);
			expect(() => structuredClone(ctx.rootCommand)).not.toThrow();
			ctx.stdout(`probe:${ctx.command.meta.name}`);
		});
		const app = new Crust("cli")
			.extend(probe)
			.add(defineCommand("known", (cmd) => cmd.action(() => {})));

		await unwrap(runApp(app, ["known"], undefined, { stdout: lineSink(lines).write }));
		expect(lines).toEqual(["probe:known"]);
		preRunCalled = false;
		// @ts-expect-error -- deliberately exercise an unknown command path.
		await expect(unwrap(runApp(app, ["unknown"]))).rejects.toMatchObject({
			code: "COMMAND_NOT_FOUND",
		});
		expect(preRunCalled).toBe(false);
	});

	it("preserves a failed invocation over post-run errors and fails success with the first cleanup error", async () => {
		const original = new Error("original");
		const cleanup = defineExtension("cleanup").postRun(() => {
			throw new Error("cleanup");
		});
		await expect(
			runApp(
				new Crust("cli").extend(cleanup).action(() => {
					throw original;
				}),
				[],
			),
		).resolves.toMatchObject({ status: "failed", error: original });

		const calls: Array<string> = [];
		const first = defineExtension("first").postRun(() => {
			calls.push("first");
			throw new Error("first cleanup");
		});
		const second = defineExtension("second").postRun(() => {
			calls.push("second");
			throw new Error("second cleanup");
		});
		await expect(
			unwrap(
				runApp(
					new Crust("cli").extend(first, second).action(() => {}),
					[],
				),
			),
		).rejects.toThrow("second cleanup");
		expect(calls).toEqual(["second", "first"]);
	});
});

const flagHandler = (name: string, eager = false) =>
	defineExtension(name)
		.flags({
			[name]: { type: "boolean", env: name.toUpperCase(), negatable: true },
		} as const)
		.handle(name, (ctx) => ctx.stdout(name), { eager });

/** One app per `.extend()` order; each handler prints its flag name. */
function handlerApps() {
	const [help, version, preview, dry] = [
		flagHandler("help", true),
		flagHandler("version", true),
		flagHandler("preview"),
		flagHandler("dry"),
	];
	return [
		new Crust("cli").extend(help, version, preview, dry).action(({ stdout }) => stdout("action")),
		new Crust("cli").extend(dry, preview, version, help).action(({ stdout }) => stdout("action")),
	];
}

async function handlerOutputs(argv: Array<string>) {
	return Promise.all(
		handlerApps().map(async (app) => {
			const lines: Array<string> = [];
			await app.execute({
				argv,
				io: { stdout: lineSink(lines), stderr: { write() {} } },
			});
			return lines.join("\n");
		}),
	);
}

const modeHandlingApp = (flags: FlagsDef) =>
	new Crust("cli")
		.extend(
			defineExtension("mode")
				.flags(flags)
				.handle("mode", (ctx) => ctx.stdout("handled")),
		)
		.action(({ stdout }) => stdout("action"));

describe("Extension setup, flag handlers, and noAction", () => {
	afterEach(() => void vi.unstubAllEnvs());

	it("ranks eager handlers first, then the flag given first, whatever the .extend() order", async () => {
		for (const [argv, expected] of [
			[["--preview", "--help"], "help"],
			[["--dry", "--preview", "--version"], "version"],
			[["--help", "--version"], "help"],
			[["--version", "--help"], "version"],
			[["--dry", "--preview"], "dry"],
			[["--preview", "--dry"], "preview"],
			[["--preview", "--no-dry"], "preview"],
		] as const) {
			expect(await handlerOutputs([...argv]), argv.join(" ")).toEqual([expected, expected]);
		}
	});

	it("ranks environment-sourced handlers after argv", async () => {
		vi.stubEnv("DRY", "true");
		expect(await handlerOutputs(["--preview"])).toEqual(["preview", "preview"]);
		expect(await handlerOutputs([])).toEqual(["dry", "dry"]);
	});

	it("does not handle a negated flag", async () => {
		expect(await handlerOutputs(["--no-preview"])).toEqual(["action", "action"]);
	});

	it("handles only flags that were given, not omissions that resolve to a default", async () => {
		const repeatable = modeHandlingApp({ mode: { type: "boolean", multiple: true } });
		expect((await runApp(repeatable, [], { flags: { mode: [false] } })).stdout).toBe("action\n");
		const defaulted = modeHandlingApp({ mode: { type: "boolean", default: true } });
		expect((await runApp(defaulted, [], { flags: { mode: undefined } })).stdout).toBe("action\n");
		const listed = modeHandlingApp({
			mode: { type: "string", multiple: true, delimiter: ",", default: ["a"] },
		});
		// `[]` and `--mode ""` are given: an empty list, not an omission.
		expect((await runApp(listed, [], { flags: { mode: [] } })).stdout).toBe("handled\n");
		const lines: Array<string> = [];
		await listed.execute({
			argv: ["--mode", ""],
			io: { stdout: lineSink(lines), stderr: { write() {} } },
		});
		expect(lines).toEqual(["handled"]);
	});

	it("handles any supplied value of a non-boolean flag, including JSON arrays and false", async () => {
		const app = new Crust("cli")
			.extend(
				defineExtension("json-mode")
					.flags({ mode: { type: "json" } })
					.handle("mode", (ctx) => ctx.stdout("handled")),
			)
			.action(({ stdout }) => stdout("action"));
		for (const mode of [[], [false], false]) {
			expect((await runApp(app, [], { flags: { mode } })).stdout, JSON.stringify(mode)).toBe(
				"handled\n",
			);
		}
		const lines: Array<string> = [];
		await app.execute({
			argv: ["--mode", "[]"],
			io: { stdout: lineSink(lines), stderr: { write() {} } },
		});
		expect(lines).toEqual(["handled"]);
	});

	it("handles a root-only flag only on the root, not a child's own flag of that name", async () => {
		const version = defineExtension("version")
			.flags({ version: { type: "boolean", recursive: false } })
			.handle("version", (ctx) => ctx.stdout("cli v1"), { eager: true });
		const app = new Crust("cli")
			.extend(version)
			.command("publish", (command) =>
				command
					.flags({ version: { type: "boolean" } })
					.action(({ flags, stdout }) => stdout(`publishing ${flags.version}`)),
			)
			.action(() => {});
		expect((await runApp(app, [], { flags: { version: true } })).stdout).toBe("cli v1\n");
		expect((await runApp(app, ["publish"], { flags: { version: true } })).stdout).toBe(
			"publishing true\n",
		);
		const lines: Array<string> = [];
		await app.execute({
			argv: ["--version", "publish"],
			io: { stdout: lineSink(lines), stderr: { write() {} } },
		});
		// The command that runs reads the flag, wherever it was typed.
		expect(lines).toEqual(["publishing true"]);
	});

	it("ranks structured run() flags by key order", async () => {
		for (const app of handlerApps()) {
			expect(await runApp(app, [], { flags: { dry: true, preview: true } })).toMatchObject({
				status: "handled",
				by: "dry",
			});
			expect(await runApp(app, [], { flags: { preview: true, dry: true } })).toMatchObject({
				status: "handled",
				by: "preview",
			});
		}
	});

	it("runs preRun after every setup and before validation, only when the action runs", async () => {
		const seen: Array<string> = [];
		const gate = defineExtension("gate")
			.flags({ stop: { type: "boolean" } })
			.preRun(() => void seen.push("preRun"))
			.setup(() => void seen.push("gate setup"))
			.handle("stop", () => void seen.push("stop"));
		const fallback = defineExtension("fallback")
			.setup(() => void seen.push("fallback setup"))
			.noAction(() => void seen.push("noAction"));
		const app = new Crust("cli")
			.args({ name: "file", type: "string", required: true })
			.extend(gate, fallback)
			.command("group", (command) => command)
			.action(() => void seen.push("action"));

		// The types require the `file` argument and take no `stop` alone; the erased app takes any input.
		const erased: AnyCrust = app;
		expect(await runApp(erased, [], {})).toMatchObject({ status: "failed" });
		expect(seen).toEqual(["gate setup", "fallback setup", "preRun"]);
		seen.length = 0;
		await unwrap(runApp(app, [], { args: { file: "x" } }));
		expect(seen).toEqual(["gate setup", "fallback setup", "preRun", "action"]);
		seen.length = 0;
		expect(await runApp(erased, [], { flags: { stop: true } })).toMatchObject({
			status: "handled",
			by: "gate",
		});
		expect(seen).toEqual(["gate setup", "fallback setup", "stop"]);
		seen.length = 0;
		expect(await runApp(app, ["group"])).toMatchObject({ status: "handled", by: "fallback" });
		expect(seen).toEqual(["gate setup", "fallback setup", "noAction"]);
	});

	it("passes setup the same context object as later hooks", async () => {
		const seen = new WeakSet<object>();
		let sameInPostRun = false;
		const tracker = defineExtension("tracker")
			.setup((ctx) => void seen.add(ctx))
			.postRun((ctx) => void (sameInPostRun = seen.has(ctx)));
		await unwrap(
			runApp(
				new Crust("cli").extend(tracker).action(() => {}),
				[],
			),
		);
		expect(sameInPostRun).toBe(true);
	});

	it("runs deferred setup cleanup in reverse after postRun and Context disposal, even when a later setup throws", async () => {
		const seen: Array<string> = [];
		const resource = defineContext("resource").setup(() => ({
			async [Symbol.asyncDispose]() {
				seen.push("dispose");
			},
		}));
		const extension = (name: string) =>
			defineExtension(name)
				.setup(({ defer }) => {
					seen.push(`setup ${name}`);
					defer(() => void seen.push(`cleanup ${name}`));
				})
				.postRun(() => void seen.push(`postRun ${name}`));
		const app = new Crust("cli")
			.provide(resource())
			.extend(extension("a"), extension("b"))
			.action(async ({ ctx }) => {
				await ctx.resource;
			});

		await unwrap(runApp(app, []));
		expect(seen).toEqual([
			"setup a",
			"setup b",
			"postRun b",
			"postRun a",
			"dispose",
			"cleanup b",
			"cleanup a",
		]);

		seen.length = 0;
		const boom = defineExtension("boom").setup(() => {
			throw new Error("boom");
		});
		const failing = new Crust("cli")
			.extend(extension("a"), boom, extension("b"))
			.action(() => void seen.push("action"));
		await expect(unwrap(runApp(failing, []))).rejects.toThrow("boom");
		expect(seen).toEqual(["setup a", "postRun b", "postRun a", "cleanup a"]);

		let late: ((cleanup: () => void) => void) | undefined;
		const leaky = defineExtension("leaky").setup(({ defer }) => {
			late = defer;
		});
		await unwrap(
			runApp(
				new Crust("cli").extend(leaky).action(() => {}),
				[],
			),
		);
		expect(() => late?.(() => {})).toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				details: expect.objectContaining({ reason: "extension-defer-after-setup" }),
			}),
		);
	});
});

/** A renderer that tags every member call, so tests read one ordered transcript. */
function tagging(lines: Array<string>) {
	return {
		text: (chunk: string | Uint8Array) => void lines.push(`text:${String(chunk).trimEnd()}`),
		diag: (chunk: string | Uint8Array) => void lines.push(`diag:${String(chunk).trimEnd()}`),
		result: (value: unknown) => void lines.push(`result:${JSON.stringify(value)}`),
		error: (error: unknown) => void lines.push(`error:${messageOf(error)}`),
	};
}

/** Execute with captured IO; stdout and stderr share one transcript, tagged by stream. */
async function executeTagged(app: AnyCrust, argv: Array<string>, lines: Array<string>) {
	return app.execute({
		argv,
		io: {
			stdout: { write: (chunk) => void lines.push(`stdout:${String(chunk).trimEnd()}`) },
			stderr: { write: (chunk) => void lines.push(`stderr:${String(chunk).trimEnd()}`) },
		},
	});
}

/** An Extension whose setup writes through a Context, then throws. */
function brokenSetup(failure: unknown = new Error("setup failed")) {
	const logger = defineContext("logger").setup(({ stdout }) => {
		stdout("logger:setup");
		return stdout;
	});
	return defineExtension("broken")
		.provide(logger())
		.use(logger)
		.setup(async ({ ctx }) => {
			await ctx.logger;
			throw failure;
		});
}

const silentRenderer = (name: string) => defineExtension(name).renderer(() => undefined);

describe("Extension renderer", () => {
	let originalExitCode: number | string | null | undefined;

	beforeEach(() => {
		originalExitCode = process.exitCode;
	});

	afterEach(() => {
		process.exitCode = originalExitCode ?? 0;
	});

	it("routes action and Context output and the result through the renderer, but not the Extension's own output", async () => {
		const lines: Array<string> = [];
		const logger = defineContext("logger").setup(({ stderr }) => stderr);
		const render = defineExtension("render")
			.renderer(() => tagging(lines))
			.preRun((ctx) => ctx.stdout("preRun"))
			.postRun((ctx, outcome) => ctx.stderr(`postRun:${outcome.status}`));
		const app = new Crust("cli")
			.provide(logger())
			.extend(render)
			.add(
				defineCommand("log", (cmd) =>
					cmd.use(logger).action(async ({ ctx, stdout }) => {
						stdout("action");
						(await ctx.logger)("logged");
						return { ok: true };
					}),
				),
			);

		expect(await executeTagged(app, ["log"], lines)).toBe(0);
		expect(lines).toEqual([
			"stdout:preRun",
			"text:action",
			"diag:logged",
			'result:{"ok":true}',
			"stderr:postRun:completed",
		]);
	});

	it("chooses the renderer after every setup and flushes earlier action-side output through it in order", async () => {
		const lines: Array<string> = [];
		const logger = defineContext("logger").setup(({ stdout, stderr }) => {
			stdout("logger:setup");
			stderr("logger:diag");
			return stdout;
		});
		const early = defineExtension("early")
			.provide(logger())
			.use(logger)
			.setup(async ({ ctx }) => {
				await ctx.logger;
			});
		let configured = false;
		const seen: Array<boolean> = [];
		const render = defineExtension("render")
			.setup(() => void (configured = true))
			.renderer(() => (seen.push(configured), tagging(lines)));
		// The selector runs after every setup, so `.extend()` order doesn't matter.
		const app = new Crust("cli")
			.extend(render, early)
			.add(
				defineCommand("log", (cmd) =>
					cmd.use(logger).action(async ({ ctx }) => (await ctx.logger)("logger:action")),
				),
			);

		expect(await executeTagged(app, ["log"], lines)).toBe(0);
		expect(seen).toEqual([true]);
		expect(lines).toEqual([
			"text:logger:setup",
			"diag:logger:diag",
			"text:logger:action",
			"result:undefined",
		]);
	});

	it("keeps the default for an undefined selection and for omitted members", async () => {
		const lines: Array<string> = [];
		const render = defineExtension("render")
			.flags({ tagged: { type: "boolean" } })
			.renderer((ctx) =>
				ctx.flags.tagged === true
					? {
							text: (chunk) => void lines.push(`text:${String(chunk).trimEnd()}`),
							diag: (chunk) => void lines.push(`diag:${String(chunk).trimEnd()}`),
						}
					: undefined,
			);
		const app = new Crust("cli").extend(render).action(({ stdout }) => {
			stdout("action");
			throw new Error("boom");
		});

		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["stdout:action", "stderr:Error: boom"]);
		lines.length = 0;
		expect(await executeTagged(app, ["--tagged"], lines)).toBe(1);
		expect(lines).toEqual(["text:action", "stderr:Error: boom"]);
	});

	it("routes a setup failure, and the output waiting for it, through the renderer an argv flag selected", async () => {
		const lines: Array<string> = [];
		const render = defineExtension("render")
			.flags({ tagged: { type: "boolean" } })
			.renderer((ctx) => (ctx.flags.tagged === true ? tagging(lines) : undefined))
			.onError(() => void lines.push("onError"));
		const app = new Crust("cli").extend(render, brokenSetup()).action(() => {});

		expect(await executeTagged(app, ["--tagged"], lines)).toBe(1);
		expect(lines).toEqual(["text:logger:setup", "onError", "error:setup failed"]);
		lines.length = 0;
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["stdout:logger:setup", "onError", "stderr:Error: setup failed"]);
	});

	it("renders a setup failure by default when the selector then throws or rejects", async () => {
		const lines: Array<string> = [];
		for (const select of [
			() => {
				lines.push("selector");
				throw new Error("no renderer");
			},
			async () => {
				lines.push("selector");
				throw new Error("no async renderer");
			},
		]) {
			lines.length = 0;
			const render = defineExtension("render").renderer(select);
			const app = new Crust("cli").extend(render, brokenSetup()).action(() => {});
			expect(await executeTagged(app, [], lines)).toBe(1);
			expect(lines).toEqual(["selector", "stdout:logger:setup", "stderr:Error: setup failed"]);
		}
	});

	it("keeps a setup failure when flushing waiting output through the renderer throws", async () => {
		const lines: Array<string> = [];
		const seen: Array<string> = [];
		const render = defineExtension("render")
			.renderer(() => ({
				...tagging(lines),
				text() {
					throw new Error("formatter failed");
				},
			}))
			.onError((error) => void seen.push(`onError:${messageOf(error)}`))
			.postRun((_ctx, outcome) => {
				if (outcome.status === "failed") {
					seen.push(`postRun:${messageOf(outcome.error)}`);
				}
			});

		const failing = new Crust("cli").extend(render, brokenSetup()).action(() => {});
		expect(await executeTagged(failing, [], lines)).toBe(1);
		expect(lines).toEqual(["error:setup failed"]);
		expect(seen).toEqual(["onError:setup failed", "postRun:setup failed"]);
		await expect(runApp(failing, [])).resolves.toMatchObject({
			status: "failed",
			error: { message: "setup failed" },
		});

		lines.length = 0;
		const cancelled = new Crust("cli")
			.extend(render, brokenSetup(new DOMException("stop", "AbortError")))
			.action(() => {});
		expect(await executeTagged(cancelled, [], lines)).toBe(130);
		expect(lines).toEqual([]);
	});

	it("writes Context output immediately when no Extension sets a renderer", async () => {
		const lines: Array<string> = [];
		const logger = defineContext("logger").setup(({ stdout }) => {
			stdout("initializing");
			return stdout;
		});
		const early = defineExtension("early")
			.provide(logger())
			.use(logger)
			.setup(async ({ ctx, stdout }) => {
				await ctx.logger;
				lines.push("pulled");
				stdout("ready");
			});
		const app = new Crust("cli").extend(early).action(() => {});

		expect(await executeTagged(app, [], lines)).toBe(0);
		expect(lines).toEqual(["stdout:initializing", "pulled", "stdout:ready"]);
		const outcome = await runApp(app, []);
		expect(outcome.stdout).toBe("initializing\nready\n");
	});

	it("keeps the bytes of Context output waiting for the renderer as they were written", async () => {
		const lines: Array<string> = [];
		const logger = defineContext("logger").setup(({ stdout }) => {
			const reused = Buffer.from("a");
			stdout.write(reused);
			reused[0] = 0x62;
			stdout.write(reused);
			return stdout;
		});
		const early = defineExtension("early")
			.provide(logger())
			.use(logger)
			.setup(async ({ ctx }) => {
				await ctx.logger;
			});
		const render = defineExtension("render").renderer(() => tagging(lines));
		const app = new Crust("cli").extend(render, early).action(() => {});

		expect(await executeTagged(app, [], lines)).toBe(0);
		expect(lines).toEqual(["text:a", "text:b", "result:undefined"]);
	});

	it("selects the renderer for a routing or argv failure from the flags the command line gave", async () => {
		const lines: Array<string> = [];
		const seen: Array<unknown> = [];
		let broken = false;
		const render = defineExtension("render")
			.flags({ tagged: { type: "boolean" } })
			.renderer((ctx) => {
				seen.push(ctx.flags.tagged);
				if (broken) {
					throw new Error("no renderer");
				}
				return ctx.flags.tagged === true ? tagging(lines) : undefined;
			})
			.onError(() => void lines.push("onError"));
		const routed = new Crust("cli")
			.extend(render)
			.add(defineCommand("known", (cmd) => cmd.action(() => {})));

		expect(await executeTagged(routed, ["nope", "--tagged"], lines)).toBe(2);
		expect(lines).toEqual(["onError", 'error:Unknown command "nope".']);
		lines.length = 0;
		expect(await executeTagged(routed, ["known", "--bogus", "--tagged"], lines)).toBe(2);
		expect(lines).toEqual(["onError", 'error:Unknown flag "--bogus"']);
		lines.length = 0;
		expect(await executeTagged(routed, ["nope"], lines)).toBe(2);
		expect(lines).toEqual(["onError", 'stderr:Error: Unknown command "nope".']);
		lines.length = 0;
		broken = true;
		expect(await executeTagged(routed, ["nope", "--tagged"], lines)).toBe(2);
		expect(lines).toEqual(["onError", 'stderr:Error: Unknown command "nope".']);
		expect(seen).toEqual([true, true, undefined, true]);
	});

	it("does not select the renderer for a failure before dispatch that is not a routing or argv failure", async () => {
		const lines: Array<string> = [];
		const render = defineExtension("render")
			.flags({ tagged: { type: "boolean" } })
			.renderer(() => tagging(lines));
		const db = defineContext("db")
			.flags({ url: { type: "string" } })
			.setup(() => 1);
		const other = defineContext("db").setup(() => 2);
		const app = new Crust("cli")
			.provide(db())
			.extend(render)
			.action(() => {});

		const exitCode = await app.execute({
			argv: ["--tagged"],
			io: { stderr: { write: (chunk) => void lines.push(`stderr:${String(chunk).trimEnd()}`) } },
			provide: [other()],
		});
		expect(exitCode).toBe(1);
		expect(lines).toEqual([
			expect.stringMatching(/^stderr:Error: Context "db" given to the provide option does not own/),
		]);
	});

	it("renders selector failures by default", async () => {
		const lines: Array<string> = [];
		const failure = new Error("no renderer");
		for (const select of [
			() => {
				throw failure;
			},
			async () => {
				throw failure;
			},
		]) {
			lines.length = 0;
			const failingRender = defineExtension("render").renderer(select);
			const app = new Crust("cli").extend(failingRender).action(() => {});
			expect(await executeTagged(app, [], lines)).toBe(1);
			expect(lines).toEqual(["stderr:Error: no renderer"]);
		}
	});

	it("awaits an async selector before any handler, preRun, or action runs", async () => {
		const lines: Array<string> = [];
		const logger = defineContext("logger").setup(({ stdout }) => {
			stdout("logger:setup");
			return stdout;
		});
		const render = defineExtension("render")
			.provide(logger())
			.use(logger)
			.setup(async ({ ctx }) => {
				await ctx.logger;
			})
			.renderer(async () => {
				await new Promise((resolve) => {
					setTimeout(resolve, 0);
				});
				lines.push("selected");
				return tagging(lines);
			})
			.preRun(() => void lines.push("preRun"));
		const app = new Crust("cli").extend(render).action(() => ({ ok: true }));

		expect(await executeTagged(app, [], lines)).toBe(0);
		expect(lines).toEqual(["selected", "text:logger:setup", "preRun", 'result:{"ok":true}']);
	});

	it("calls error once, ahead of a function an onError hook returned", async () => {
		const lines: Array<string> = [];
		let claim: boolean | "throw" | "throw-printing" = false;
		const presenter = defineExtension("presenter").onError((error, ctx) => {
			if (claim === "throw") {
				throw new Error("hook broke");
			}
			if (claim === "throw-printing") {
				return () => {
					throw new Error("printer broke");
				};
			}
			if (!claim) {
				return undefined;
			}
			return () => ctx.stderr(`claimed:${messageOf(error)}`);
		});
		const render = defineExtension("render").renderer(() => tagging(lines));
		const app = new Crust("cli").extend(presenter, render).action(() => {
			throw new Error("boom");
		});

		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["error:boom"]);
		lines.length = 0;
		claim = "throw";
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["error:boom"]);
		lines.length = 0;
		claim = "throw-printing";
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["error:boom"]);
		lines.length = 0;
		claim = true;
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["error:boom"]);

		// A renderer without `error` leaves the failure to the function returned.
		lines.length = 0;
		const plain = defineExtension("render").renderer(() => ({
			text: (chunk) => void lines.push(`text:${String(chunk)}`),
			diag: (chunk) => void lines.push(`diag:${String(chunk)}`),
		}));
		const unrendered = new Crust("cli").extend(presenter, plain).action(() => {
			throw new Error("boom");
		});
		expect(await executeTagged(unrendered, [], lines)).toBe(1);
		expect(lines).toEqual(["stderr:claimed:boom"]);
	});

	it("calls error for postRun and cleanup failures after a successful action", async () => {
		const lines: Array<string> = [];
		const render = defineExtension("render").renderer(() => tagging(lines));
		const late = defineExtension("late").postRun(() => {
			throw new Error("postRun failed");
		});
		const leaky = defineExtension("leaky").setup(({ defer }) =>
			defer(() => {
				throw new Error("cleanup failed");
			}),
		);

		for (const [failing, message] of [
			[late, "postRun failed"],
			[leaky, "cleanup failed"],
		] as const) {
			lines.length = 0;
			const app = new Crust("cli").extend(render, failing).action(() => 1);
			expect(await executeTagged(app, [], lines)).toBe(1);
			expect(lines).toEqual(["result:1", `error:${message}`]);
		}
	});

	it("calls cleanup once per disposal failure after a rendered failure, else writes Core's lines", async () => {
		const lines: Array<string> = [];
		let cleanup: ((error: unknown) => void) | undefined;
		const render = defineExtension("render").renderer(() => ({
			...tagging(lines),
			...(cleanup && { cleanup }),
		}));
		const leaky = defineExtension("leaky").setup(({ defer }) => {
			defer(() => {
				throw new Error("db close failed");
			});
			defer(() => {
				throw new Error("cache close failed");
			});
		});
		const app = new Crust("cli").extend(render, leaky).action(() => {
			throw new Error("boom");
		});

		// Two failing cleanups reach Core as one SuppressedError; the renderer gets each failure.
		cleanup = (error) => void lines.push(`cleanup:${messageOf(error)}`);
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["error:boom", "cleanup:db close failed", "cleanup:cache close failed"]);

		lines.length = 0;
		cleanup = undefined;
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual([
			"error:boom",
			"stderr:Cleanup failed: db close failed\nCleanup failed: cache close failed",
		]);

		// A failing renderer must never hide the cleanup failure.
		lines.length = 0;
		cleanup = () => {
			throw new Error("renderer broke");
		};
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual([
			"error:boom",
			"stderr:Cleanup failed: db close failed",
			"stderr:Cleanup failed: cache close failed",
		]);
	});

	it("falls back to Core's rendering when error throws, and stays silent on cancellation", async () => {
		const lines: Array<string> = [];
		const render = defineExtension("render").renderer(() => ({
			...tagging(lines),
			error() {
				throw new Error("renderer broke");
			},
		}));
		const app = new Crust("cli").extend(render).action(() => {
			throw new Error("boom");
		});
		expect(await executeTagged(app, [], lines)).toBe(1);
		expect(lines).toEqual(["stderr:Error: boom"]);

		lines.length = 0;
		const cancelled = new Crust("cli")
			.extend(defineExtension("render").renderer(() => tagging(lines)))
			.action(() => {
				throw new DOMException("stop", "AbortError");
			});
		expect(await executeTagged(cancelled, [], lines)).toBe(130);
		expect(lines).toEqual([]);
	});

	it("calls result only for a completed action, and a throwing result fails the invocation", async () => {
		const lines: Array<string> = [];
		const outcomes: Array<string> = [];
		const render = defineExtension("render")
			.flags({ info: { type: "boolean" } })
			.handle("info", (ctx) => ctx.stdout("info"))
			.renderer(() => ({
				...tagging(lines),
				result(value) {
					if (value === "bad") {
						throw new Error("cannot render bad");
					}
					lines.push(`result:${String(value)}`);
				},
			}))
			.postRun((_ctx, outcome) => void outcomes.push(outcome.status));
		const app = new Crust("cli").extend(render).add(
			defineCommand("good", (cmd) => cmd.action(() => "good")),
			defineCommand("bad", (cmd) => cmd.action(() => "bad")),
			defineCommand("group", (cmd) => cmd),
		);

		expect(await executeTagged(app, ["good", "--info"], lines)).toBe(0);
		expect(await executeTagged(app, ["group"], lines)).toBe(0);
		expect(lines).toEqual(["stdout:info"]);
		lines.length = 0;

		await expect(runApp(app, ["good"])).resolves.toMatchObject({ status: "completed" });
		expect(lines).toEqual(["result:good"]);
		lines.length = 0;
		const failed = await runApp(app, ["bad"]);
		expect(failed).toMatchObject({ status: "failed", error: { message: "cannot render bad" } });
		// run() never renders failures; the caller reads outcome.error.
		expect(lines).toEqual([]);
		expect(outcomes).toEqual(["handled", "completed", "completed", "failed"]);
	});

	it("rejects two renderer Extensions", async () => {
		await expect(
			new Crust("cli").extend(silentRenderer("a"), silentRenderer("b")).snapshot(),
		).rejects.toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				message: 'Extensions "a" and "b" both set renderer; an application can have one',
				details: expect.objectContaining({ reason: "duplicate-renderer" }),
			}),
		);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// .execute() — Full execution pipeline tests
// ────────────────────────────────────────────────────────────────────────────

const failingApp = () =>
	new Crust("cli").action(() => {
		throw new Error("boom");
	});

/** An Extension that records what its `onError` hook saw. */
function onErrorObserver() {
	const seen: Array<{ command: string; path: ReadonlyArray<string>; flags: object }> = [];
	const observer = defineExtension("observer")
		.flags({ trace: { type: "boolean" }, tag: { type: "string", multiple: true } })
		.onError((_error, ctx) => {
			seen.push({
				command: ctx.command.meta.name,
				path: ctx.commandPath,
				flags: { ...ctx.flags },
			});
		});
	return { seen, observer };
}

describe("Extension onError hooks", () => {
	let originalExitCode: number | string | null | undefined;
	let stderrChunks: Array<string>;

	beforeEach(() => {
		originalExitCode = process.exitCode;
		stderrChunks = [];
		captureDefaultIO({ 2: () => stderrChunks });
		process.exitCode = 0;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		process.exitCode = originalExitCode ?? 0;
	});

	it("calls every hook, then the first function returned, and retains the nonzero exit status", async () => {
		const order: Array<string> = [];
		const first = defineExtension("first").onError(() => void order.push("first"));
		const presenter = defineExtension("presenter").onError((error, ctx) => {
			order.push("presenter");
			return () => {
				order.push("presenter prints");
				ctx.stderr(`pretty: ${messageOf(error)}`);
			};
		});
		const later = defineExtension("later").onError((error, ctx) => {
			order.push("later");
			return () => ctx.stderr(`later: ${messageOf(error)}`);
		});

		await failingApp().extend(first, presenter, later).execute({ argv: [] });
		expect(order).toEqual(["first", "presenter", "later", "presenter prints"]);
		expect(stderrChunks.join("\n")).not.toContain("later: boom");
		expect(stderrChunks.join("\n")).toContain("pretty: boom");
		expect(stderrChunks.join("\n")).not.toContain("Error: boom");
		expect(process.exitCode).toBe(1);
	});

	it("hands a setup's failure to onError hooks before work the setup queued runs", async () => {
		let state = "queued";
		let seen: string | undefined;
		const probe = defineExtension("probe")
			.setup(() => {
				queueMicrotask(() => {
					state = "ran";
				});
				throw new Error("boom");
			})
			.onError(() => {
				seen = state;
				return () => {};
			});

		const earlier = defineExtension("earlier").setup(() => Promise.resolve());
		for (const app of [new Crust("cli").extend(probe), new Crust("cli").extend(earlier, probe)]) {
			state = "queued";
			seen = undefined;
			expect(await app.execute({ argv: [] })).toBe(1);
			expect(seen).toBe("queued");
		}
	});

	it("keeps invocation Contexts live through onError and disposes them afterwards", async () => {
		let disposed = false;
		let pulled = false;
		const resource = defineContext("resource").setup(() => ({
			[Symbol.dispose]() {
				disposed = true;
			},
		}));
		const observer = defineExtension("observer")
			.use(resource)
			.onError(async (_error, ctx) => {
				await ctx.ctx.resource;
				pulled = true;
				return () => {};
			});
		const app = new Crust("cli")
			.provide(resource())
			.extend(observer)
			.action(async ({ ctx }) => {
				await ctx.resource;
				throw new Error("boom");
			});

		await app.execute({ argv: [] });
		expect(pulled).toBe(true);
		expect(disposed).toBe(true);
	});

	it("pre-handles a Context read without awaiting in onError after a routing failure", async () => {
		const db = defineContext("db").setup(() => "db");
		let read: Promise<string> | undefined;
		const renderer = defineExtension("renderer")
			.use(db)
			.onError((_error, ctx) => {
				read = ctx.ctx.db;
				return () => {};
			});
		const app = new Crust("cli")
			.provide(db())
			.extend(renderer)
			.add(defineCommand("known", (cmd) => cmd.action(() => {})));
		let unhandled: unknown;
		const onUnhandled = (error: unknown) => {
			unhandled = error;
		};
		process.on("unhandledRejection", onUnhandled);
		try {
			expect(await app.execute({ argv: ["nope"] })).toBe(2);
			await new Promise((resolve) => {
				setTimeout(resolve, 0);
			});
			expect(unhandled).toBeUndefined();
			await expect(read).rejects.toMatchObject({ details: { reason: "context-after-disposal" } });
		} finally {
			process.off("unhandledRejection", onUnhandled);
		}
	});

	it("passes the same context identity from preRun to onError", async () => {
		let preRunContext: unknown;
		let onErrorContext: unknown;
		const observer = defineExtension("observer")
			.preRun((ctx) => {
				preRunContext = ctx;
			})
			.onError((_error, ctx) => {
				onErrorContext = ctx;
				return () => {};
			});

		expect(await failingApp().extend(observer).execute({ argv: [] })).toBe(1);
		expect(preRunContext).toBeDefined();
		expect(onErrorContext).toBe(preRunContext);
	});

	it("runs what onError defers after the failure printed, last first, also when printing throws", async () => {
		const lines: Array<string> = [];
		let printerThrows = false;
		const deferring = defineExtension("deferring").onError((_error, { defer, stderr }) => {
			defer(() => void lines.push("cleanup 1"));
			defer(() => {
				lines.push("cleanup 2");
				throw new Error("cleanup broke");
			});
			return () => {
				if (printerThrows) {
					throw new Error("printer broke");
				}
				stderr("printed");
			};
		});
		const app = new Crust("cli")
			.extend(deferring)
			.add(defineCommand("known", (cmd) => cmd.action(() => {})))
			.action(() => {
				throw new Error("boom");
			});

		// After the action failed, and after routing failed, before any context was built.
		for (const [argv, exitCode, message] of [
			[[], 1, "boom"],
			[["known", "--bogus"], 2, 'Unknown flag "--bogus"'],
		] as const) {
			for (const throws of [false, true]) {
				lines.length = 0;
				printerThrows = throws;
				expect(await executeTagged(app, [...argv], lines)).toBe(exitCode);
				expect(lines).toEqual([
					throws ? `stderr:Error: ${message}` : "stderr:printed",
					"cleanup 2",
					"stderr:Cleanup failed: cleanup broke",
					"cleanup 1",
				]);
			}
		}
	});

	it("runs every deferred cleanup when reporting one that failed throws too", async () => {
		const lines: Array<string> = [];
		const deferring = defineExtension("deferring").onError((_error, { defer, stderr }) => {
			defer(() => void lines.push("restore"));
			defer(() => {
				throw new Error("cleanup broke");
			});
			return () => stderr("printed");
		});
		const app = new Crust("cli")
			.extend(deferring)
			.add(defineCommand("known", (cmd) => cmd.action(() => {})))
			.action(() => {
				throw new Error("boom");
			});

		for (const [argv, exitCode] of [
			[["known", "--bogus"], 2],
			[[], 1],
		] as const) {
			lines.length = 0;
			const code = await app.execute({
				argv: [...argv],
				io: {
					stdout: { write: () => {} },
					stderr: {
						write(chunk) {
							if (String(chunk).startsWith("Cleanup failed")) {
								throw new Error("stderr closed");
							}
							lines.push(String(chunk).trimEnd());
						},
					},
				},
			});
			expect(code).toBe(exitCode);
			expect(lines).toEqual(["printed", "restore"]);
		}
	});

	it("accepts onError's defer only while onError hooks run", async () => {
		const lines: Array<string> = [];
		let kept: ((cleanup: () => void) => void) | undefined;
		const deferring = defineExtension("deferring").onError((_error, { defer, stderr }) => {
			kept = defer;
			return () => {
				defer(() => void lines.push("cleanup from the printer"));
				stderr("printed");
			};
		});
		const app = new Crust("cli")
			.extend(deferring)
			.add(defineCommand("known", (cmd) => cmd.action(() => {})))
			.action(() => {
				throw new Error("boom");
			});
		const refused = expect.objectContaining({
			code: "DEFINITION",
			details: expect.objectContaining({ reason: "extension-defer-after-setup" }),
		});

		for (const [argv, exitCode, message] of [
			[["known", "--bogus"], 2, 'Unknown flag "--bogus"'],
			[[], 1, "boom"],
		] as const) {
			lines.length = 0;
			expect(await executeTagged(app, [...argv], lines)).toBe(exitCode);
			// The printer's `defer` throws, so Core's default prints the failure.
			expect(lines).toEqual([`stderr:Error: ${message}`]);
			expect(() => kept?.(() => {})).toThrow(refused);
		}
	});

	it("attributes handled and core-rendered failures before postRun", async () => {
		const handled: Array<unknown> = [];
		const unhandled: Array<unknown> = [];
		const presenterId = "presenter";
		const presenter = defineExtension(presenterId)
			.onError(() => () => {})
			.postRun((_ctx, outcome) => void handled.push(outcome));
		const observer = defineExtension("observer").postRun(
			(_ctx, outcome) => void unhandled.push(outcome),
		);

		await failingApp().extend(presenter).execute({ argv: [] });
		await failingApp().extend(observer).execute({ argv: [] });
		expect(handled[0]).toMatchObject({ status: "failed", by: presenterId });
		expect(Object.isFrozen(handled[0])).toBe(true);
		expect(unhandled[0]).toMatchObject({ status: "failed" });
		expect(unhandled[0]).not.toHaveProperty("by");
	});

	it("falls through to Core's renderer without attribution when an onError hook throws", async () => {
		let laterRan = false;
		const outcomes: Array<unknown> = [];
		const thrower = defineExtension("thrower")
			.onError(() => {
				throw new Error("renderer broke");
			})
			.postRun((_ctx, outcome) => void outcomes.push(outcome));
		const later = defineExtension("later").onError(() => {
			laterRan = true;
			return () => {};
		});

		await failingApp().extend(thrower, later).execute({ argv: [] });
		expect(laterRan).toBe(false);
		expect(stderrChunks.join("\n")).toContain("Error: boom");
		expect(outcomes[0]).toMatchObject({ status: "failed" });
		expect(outcomes[0]).not.toHaveProperty("by");
		expect(process.exitCode).toBe(1);
	});

	it("falls through to Core's renderer without attribution when the returned function throws", async () => {
		const outcomes: Array<unknown> = [];
		const printer = defineExtension("printer")
			.onError(() => () => {
				throw new Error("printer broke");
			})
			.postRun((_ctx, outcome) => void outcomes.push(outcome));

		await failingApp().extend(printer).execute({ argv: [] });
		expect(stderrChunks.join("\n")).toContain("Error: boom");
		expect(stderrChunks.join("\n")).not.toContain("printer broke");
		expect(outcomes[0]).toMatchObject({ status: "failed" });
		expect(outcomes[0]).not.toHaveProperty("by");
		expect(process.exitCode).toBe(1);
	});

	it("sees the routed command when its argv fails to parse, and the last one matched when routing fails", async () => {
		const seen: Array<{ name: string; path: ReadonlyArray<string>; error: string }> = [];
		const observer = defineExtension("observer").onError((error, ctx) => {
			seen.push({
				name: ctx.command.meta.name,
				path: ctx.commandPath,
				error: messageOf(error),
			});
		});
		const app = new Crust("cli")
			.extend(observer)
			.add(defineCommand("sub", { aliases: ["s"] }, (cmd) => cmd.action(() => {})))
			.command("group", (group) =>
				group.command("leaf", (leaf) =>
					leaf.flags({ force: { type: "boolean" } }).action(() => {}),
				),
			);

		await app.execute({ argv: ["s", "--bogus"] });
		await app.execute({ argv: ["nope"] });
		await app.execute({ argv: ["group", "--force", "leaf"] });
		expect(seen).toEqual([
			{ name: "sub", path: ["cli", "sub"], error: 'Unknown flag "--bogus"' },
			{ name: "cli", path: ["cli"], error: expect.stringContaining('"nope"') },
			{
				name: "group",
				path: ["cli", "group"],
				error: 'Unknown flag "--force"; flags of subcommand "leaf" go after its name',
			},
		]);
	});

	describe("flags after routing or argv syntax fails", () => {
		const quiet = { stderr: { write() {} } };
		it("gives the flags on either side of a bad token and resolves no default", async () => {
			const { seen, observer } = onErrorObserver();
			const parseDefault = vi.fn((text: string) => {
				throw new Error(`unreadable ${text}`);
			});
			const app = new Crust("cli")
				.extend(observer)
				.flags({ level: { type: "string", default: "info", parse: parseDefault } })
				.args({ name: "file", type: "string", default: "x", parse: parseDefault })
				.action(() => {});

			await app.execute({ argv: ["--trace", "--bogus", "--tag", "a"], io: quiet });
			expect(seen).toEqual([{ command: "cli", path: ["cli"], flags: { trace: true, tag: ["a"] } }]);
			expect(parseDefault).not.toHaveBeenCalled();
		});

		it("keeps earlier occurrences when a later one has no value", async () => {
			const { seen, observer } = onErrorObserver();
			const app = new Crust("cli").extend(observer).action(() => {});

			await app.execute({ argv: ["--tag", "first", "--tag", "--trace"], io: quiet });
			expect(seen[0]?.flags).toEqual({ tag: ["first"], trace: true });
		});

		it("reads them as the last command routing matched does, under a passthrough root too", async () => {
			const { seen, observer } = onErrorObserver();
			const app = new Crust("cli")
				.extend(observer)
				.args({ name: "words", type: "string", variadic: "passthrough" })
				.command("math", (math) => math.command("add", (add) => add.action(() => {})))
				.action(() => {});

			await app.execute({ argv: ["math", "ad", "--trace"], io: quiet });
			expect(seen).toEqual([{ command: "math", path: ["cli", "math"], flags: { trace: true } }]);
		});

		it("reads them before the first hook runs, from the argv the hooks see", async () => {
			const argv = ["--level", "warn", "--bogus"];
			const parseLevel = vi.fn((text: string) => text.toUpperCase());
			const seen: Array<unknown> = [];
			const first = defineExtension("first").onError(() => {
				// Before anything reads `flags`: recovery has already converted `--level`.
				seen.push(parseLevel.mock.calls.length);
				argv.push("--trace");
			});
			const second = defineExtension("second")
				.flags({ trace: { type: "boolean" }, level: { type: "string", parse: parseLevel } })
				.onError((_error, ctx) => void seen.push([ctx.argv, { ...ctx.flags }]));
			await new Crust("cli")
				.extend(first, second)
				.action(() => {})
				.execute({ argv, io: quiet });
			expect(seen).toEqual([1, [["--level", "warn", "--bogus"], { level: "WARN" }]]);
		});

		it("reads the argv execute() was given, whatever the caller does to its array later", async () => {
			const { seen, observer } = onErrorObserver();
			const argv = ["--bogus"];
			const done = new Crust("cli")
				.extend(observer)
				.action(() => {})
				.execute({ argv, io: quiet });
			argv.push("--trace");
			await done;
			expect(seen).toEqual([{ command: "cli", path: ["cli"], flags: {} }]);
		});

		it("reads past a hole in argv", async () => {
			const seen: Array<unknown> = [];
			const observer = defineExtension("observer")
				.flags({ trace: { type: "boolean" } })
				.onError((error, ctx) => void seen.push([messageOf(error), { ...ctx.flags }]));
			const argv = ["--bogus"];
			argv[2] = "--trace";
			await new Crust("cli")
				.extend(observer)
				.action(() => {})
				.execute({ argv, io: quiet });
			expect(seen).toEqual([['Unknown flag "--bogus"', { trace: true }]]);
		});

		it("gives an ordinary object, as dispatch does, with a flag named constructor as its own", async () => {
			const seen: Array<unknown> = [];
			const observer = defineExtension("observer")
				.flags({ trace: { type: "boolean" }, constructor: { type: "string" } })
				.onError(
					(_error, ctx) => void seen.push(Object.getPrototypeOf(ctx.flags), ctx.flags.constructor),
				);
			await new Crust("cli")
				.extend(observer)
				.action(() => {})
				.execute({ argv: ["--trace", "--constructor", "c", "--bogus"], io: quiet });
			expect(seen).toEqual([Object.prototype, "c"]);
		});

		it.each([
			["an Error", new Error("closed")],
			["a PARSE error", new CrustError("PARSE", "closed")],
		])("gives none for a failure that is not about argv, %s included", async (_, thrown) => {
			const { seen, observer } = onErrorObserver();
			const app = new Crust("cli")
				.extend(observer)
				.flags({ old: { type: "boolean", deprecated: "Use --new." } })
				.action(() => {});
			let writes = 0;
			// The deprecation warning is written after argv parsed and before dispatch has a context.
			await app.execute({
				argv: ["--old", "--trace"],
				io: {
					stderr: {
						write() {
							if (writes++ === 0) {
								throw thrown;
							}
						},
					},
				},
			});
			expect(seen).toEqual([{ command: "cli", path: ["cli"], flags: {} }]);
		});
	});

	it("falls through to Core's default renderer and never runs for run()", async () => {
		let onErrorRan = false;
		const observer = defineExtension("observer").onError(() => {
			onErrorRan = true;
		});

		await failingApp().extend(observer).execute({ argv: [] });
		expect(stderrChunks.join("\n")).toContain("Error: boom");
		expect(onErrorRan).toBe(true);

		onErrorRan = false;
		stderrChunks = [];
		await expect(unwrap(runApp(failingApp().extend(observer), []))).rejects.toThrow("boom");
		expect(onErrorRan).toBe(false);
		expect(stderrChunks).toEqual([]);
	});
});

describe("run()", () => {
	let originalExitCode: number | string | null | undefined;

	beforeEach(() => {
		originalExitCode = process.exitCode;
		process.exitCode = 0;
	});

	afterEach(() => {
		process.exitCode = originalExitCode ?? 0;
	});

	it("captures the original CrustError without rendering or setting exitCode", async () => {
		const stderrLines: Array<string> = [];
		const app = new Crust("test").flags({ port: { type: "number" } }).action(() => {});

		await expect(
			unwrap(
				runApp(
					app,
					[],
					{ flags: { unknown: true } },
					// @ts-expect-error -- unknown flag makes the compatibility overload's IO parameter never.
					{
						stderr: (text: string) => stderrLines.push(text),
					},
				),
			),
		).rejects.toMatchObject({ code: "PARSE" });
		expect(stderrLines).toEqual([]);
		// run() never touches process status
		expect(process.exitCode).toBe(0);
	});

	it("makes explicitly injected run IO ambient during the invocation", async () => {
		const out: Array<string> = [];
		const err: Array<string> = [];
		const app = new Crust("test").action(() => {
			const io = getAmbientTerminalIO();
			io?.stdout("ambient out");
			io?.stderr("ambient err");
		});

		const result = await unwrap(
			runApp(app, [], undefined, {
				stdout: lineSink(out).write,
				stderr: lineSink(err).write,
			}),
		);

		expect(out).toEqual(["ambient out"]);
		expect(err).toEqual(["ambient err"]);
		expect(result.stdout).toBe("ambient out\n");
		expect(result.stderr).toBe("ambient err\n");
		expect(getAmbientTerminalIO()).toBeUndefined();
	});
});

const failingDisposer = (message: string) =>
	defineContext("resource").setup(() => ({
		[Symbol.dispose]() {
			throw new Error(message);
		},
	}));

const recordingOnError = (seen: Array<unknown>, claim = false) =>
	defineExtension("errors").onError((error, ctx) => {
		seen.push(error);
		return claim ? () => ctx.stderr(`pretty: ${String(error)}`) : undefined;
	});

describe("Crust .execute()", () => {
	let originalExitCode: number | string | null | undefined;
	let stderrChunks: Array<string>;

	beforeEach(() => {
		originalExitCode = process.exitCode;
		stderrChunks = [];
		captureDefaultIO({ 2: () => stderrChunks });
		process.exitCode = 0;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		process.exitCode = originalExitCode ?? 0;
	});

	it("offers AbortError to onError hooks before the silent default", async () => {
		const seen: Array<unknown> = [];
		const cancelRenderer = defineExtension("cancel-renderer").onError((error, ctx) => {
			seen.push(error);
			return () => ctx.stderr("Operation cancelled");
		});

		const app = new Crust("test").extend(cancelRenderer).action(() => {
			throw new DOMException("Prompt was cancelled.", "AbortError");
		});

		await app.execute({ argv: [] });

		expect(process.exitCode).toBe(130);
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({ name: "AbortError" });
		expect(stderrChunks.join("\n")).toContain("Operation cancelled");
	});

	it("reports an unknown flag plainly when the subcommand after it cannot be built", async () => {
		let recipeCalls = 0;
		const app = new Crust("app").command("broken", () => {
			recipeCalls++;
			throw new Error("recipe boom");
		});

		expect(await app.execute({ argv: ["--bogus", "broken"] })).toBe(2);
		expect(stderrChunks.join("\n")).toContain('Unknown flag "--bogus"');
		expect(recipeCalls).toBe(1);
		process.exitCode = 0;
	});

	it("does not run a runnable parent for a typoed subcommand", async () => {
		let ran = false;
		const app = new Crust("gyst")
			.add(defineCommand("session", (cmd) => cmd.action(() => {})))
			.action(() => {
				ran = true;
			});

		await app.execute({ argv: ["sesion", "status"] });

		expect(ran).toBe(false);
		expect(process.exitCode).toBe(2);
		expect(stderrChunks.join("\n")).toContain('Unknown command "sesion".');
		process.exitCode = 0;
	});

	it("lets the command that runs read every flag wherever it was typed", async () => {
		const app = new Crust("app")
			.flags({ config: { type: "string", short: "c" } })
			.command("cp", (c) =>
				c
					.flags({ copies: { type: "string", short: "c" } })
					.args({ name: "file", type: "string", required: true })
					.action(({ args, flags, stdout }) => stdout(`${args.file} ${flags.copies}`)),
			)
			.command("rm", (c) => c.action(() => {}));
		for (const argv of [
			["-c", "2", "cp", "a.txt"],
			["cp", "-c", "2", "a.txt"],
		]) {
			const lines: Array<string> = [];
			expect(await app.execute({ argv, io: { stdout: lineSink(lines) } })).toBe(0);
			expect(lines).toEqual(["a.txt 2"]);
		}
		// A flag the running command does not know is the same error on either side of its name.
		for (const argv of [
			["-c", "x", "rm"],
			["rm", "-c", "x"],
		]) {
			const errors: Array<string> = [];
			expect(await app.execute({ argv, io: { stderr: lineSink(errors) } })).toBe(2);
			expect(errors).toEqual(['Error: Unknown flag "-c"']);
		}
	});

	it("lets an action decline a word with the error Core raises for an unknown command", async () => {
		const declined: Array<CrustError<"COMMAND_NOT_FOUND">> = [];
		const app = new Crust("app").command("tools", (tools) =>
			tools
				.args({ name: "name", type: "string", required: true })
				.command("lint", (lint) => lint.action(() => {}))
				.command("secret", { hidden: true }, (secret) => secret.action(() => {}))
				.action(({ args, command }) => {
					declined.push(unknownCommand(command, args.name));
					throw defined(declined[0], "the declined error");
				}),
		);
		expect(await runApp(app, ["tools"], { args: { name: "lnt" } })).toMatchObject({
			status: "failed",
			exitCode: 2,
			error: {
				code: "COMMAND_NOT_FOUND",
				message: 'Unknown command "lnt".',
				details: {
					input: "lnt",
					available: ["lint"],
					commandPath: ["app", "tools"],
					parentCommand: { meta: { name: "tools" } },
				},
			},
		});
		// The snapshot is for a renderer to read, not to print, and a rebuilt error still has it.
		const error = defined(declined[0], "the declined error");
		expect(Object.keys(error.details)).toEqual(["input", "available", "commandPath"]);
		const again = new CrustError("COMMAND_NOT_FOUND", "Unknown command.", error.details);
		expect(again.details.parentCommand.meta.name).toBe("tools");
	});

	it('hands a root "passthrough" action every word a subcommand does not take, as typed', async () => {
		const plugins = new Set(["deploy"]);
		const app = new Crust("app")
			.flags({ verbose: { type: "boolean", short: "v" } })
			.args(
				{ name: "plugin", type: "string", required: true },
				{ name: "argv", type: "string", variadic: "passthrough" },
			)
			.command("build", (build) => build.action(({ stdout }) => stdout("built")))
			.action(({ args, flags, command, stdout, exitCode }) => {
				if (!plugins.has(args.plugin)) {
					throw unknownCommand(command, args.plugin);
				}
				stdout(JSON.stringify({ ...args, verbose: flags.verbose }));
				exitCode(3);
			});
		const run = async (argv: Array<string>) => {
			const stdout: Array<string> = [];
			const stderr: Array<string> = [];
			const code = await app.execute({
				argv,
				io: { stdout: lineSink(stdout), stderr: lineSink(stderr) },
			});
			return { code, stdout, stderr };
		};
		expect(await run(["-v", "deploy", "--prod", "-v", "--", "x"])).toEqual({
			code: 3,
			stdout: ['{"plugin":"deploy","argv":["--prod","-v","--","x"],"verbose":true}'],
			stderr: [],
		});
		// A real subcommand still wins.
		expect(await run(["build"])).toEqual({ code: 0, stdout: ["built"], stderr: [] });
		expect(await run(["lint", "--fix"])).toMatchObject({
			code: 2,
			stderr: [expect.stringContaining('Unknown command "lint"')],
		});
	});

	it("names a bare group's commands without noAction, even with a required flag unset, and checks typed input", async () => {
		const app = new Crust("app")
			.flags({
				level: { type: "string", choices: ["debug", "info"] },
				token: { type: "string", required: true },
			})
			.command("db", (db) => db.command("migrate", (m) => m.action(() => {})))
			.command("hidden", { hidden: true }, (c) => c.action(() => {}));

		await app.execute({ argv: [] });
		expect(process.exitCode).toBe(2);
		expect(stderrChunks.join("\n")).toContain("Missing command. Available: db");

		stderrChunks.length = 0;
		await app.execute({ argv: ["--token", "t", "--level", "bogus"] });
		expect(process.exitCode).toBe(2);
		expect(stderrChunks.join("\n")).toContain("--level");

		stderrChunks.length = 0;
		await app.execute({ argv: ["--level", "info"] });
		expect(process.exitCode).toBe(2);
		expect(stderrChunks.join("\n")).toContain('Missing required flag "--token"');

		stderrChunks.length = 0;
		await app.execute({ argv: ["db"] });
		expect(process.exitCode).toBe(2);
		expect(stderrChunks.join("\n")).toContain("Missing command. Available: migrate");
		process.exitCode = 0;
	});

	it("keeps extension hooks and the action inside explicitly injected IO", async () => {
		const written: Array<string> = [];
		const observed: Array<ReturnType<typeof getAmbientTerminalIO> | undefined> = [];
		const observer = defineExtension("ambient-observer")
			.preRun(() => {
				observed.push(getAmbientTerminalIO());
			})
			.postRun(() => {
				observed.push(getAmbientTerminalIO());
			})
			.onError(() => {
				observed.push(getAmbientTerminalIO());
			});
		const app = new Crust("test").extend(observer).action(() => {
			observed.push(getAmbientTerminalIO());
			throw new Error("expected failure");
		});

		await app.execute({ argv: [], io: { stdout: lineSink(written), stderr: lineSink(written) } });

		expect(observed).toHaveLength(4);
		for (const io of observed) {
			io?.stdout("out");
			io?.stderr("err");
		}
		expect(written).toEqual([
			"Error: expected failure",
			...Array.from({ length: 4 }, () => ["out", "err"]).flat(),
		]);
		expect(getAmbientTerminalIO()).toBeUndefined();
	});

	it("does not create an ambient terminal scope when execute IO is omitted", async () => {
		const observations: Array<ReturnType<typeof getAmbientTerminalIO>> = [];
		const app = new Crust("test").action(() => {
			observations.push(getAmbientTerminalIO());
		});

		expect(await app.execute({ argv: [] })).toBe(0);
		expect(observations).toHaveLength(1);
		expect(observations[0]).toBeUndefined();
	});

	describe("cleanup failure diagnostics", () => {
		it("renders the cleanup failure after the rendered action failure without re-running onError", async () => {
			const seen: Array<unknown> = [];
			const actionError = new Error("action failed");
			const cleanupError = new Error("db close failed");
			const resource = defineContext("resource").setup(() => ({
				[Symbol.dispose]() {
					throw cleanupError;
				},
			}));
			const app = new Crust("cli")
				.provide(resource())
				.extend(recordingOnError(seen))
				.action(async ({ ctx }) => {
					await ctx.resource;
					throw actionError;
				});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(process.exitCode).toBe(1);
			expect(seen).toEqual([actionError]);
			expect(stderrChunks).toEqual(["Error: action failed", "Cleanup failed: db close failed"]);

			const outcome = await runApp(app, []);
			expect(outcome.status).toBe("failed");
			if (outcome.status !== "failed") {
				return;
			}
			const escaping = outcome.error;
			if (!(escaping instanceof Error && "suppressed" in escaping && "error" in escaping)) {
				throw escaping;
			}
			expect(escaping.name).toBe("SuppressedError");
			expect(escaping.suppressed).toBe(actionError);
			expect(escaping.error).toBe(cleanupError);
		});

		it("renders the cleanup failure even when an onError hook claims the action failure", async () => {
			const seen: Array<unknown> = [];
			const app = new Crust("cli")
				.provide(failingDisposer("db close failed")())
				.extend(recordingOnError(seen, true))
				.action(async ({ ctx }) => {
					await ctx.resource;
					throw new Error("action failed");
				});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(seen).toHaveLength(1);
			expect(stderrChunks).toEqual([
				"pretty: Error: action failed",
				"Cleanup failed: db close failed",
			]);
		});

		it.each(["x", Number.NaN])(
			"associates the cleanup failure with a primitive action failure: %o",
			async (actionError) => {
				const seen: Array<unknown> = [];
				const app = new Crust("cli")
					.provide(failingDisposer("db close failed")())
					.extend(recordingOnError(seen))
					.action(async ({ ctx }) => {
						await ctx.resource;
						throw actionError;
					});

				expect(await app.execute({ argv: [] })).toBe(1);
				expect(seen).toEqual([actionError]);
				expect(stderrChunks).toEqual([
					`Error: ${String(actionError)}`,
					"Cleanup failed: db close failed",
				]);
			},
		);

		it("exits 130 and renders only the cleanup failure when cancellation cleanup fails", async () => {
			const seen: Array<unknown> = [];
			const app = new Crust("cli")
				.provide(failingDisposer("db close failed")())
				.extend(recordingOnError(seen))
				.action(async ({ ctx }) => {
					await ctx.resource;
					throw new DOMException("Prompt was cancelled.", "AbortError");
				});

			expect(await app.execute({ argv: [] })).toBe(130);
			expect(process.exitCode).toBe(130);
			expect(seen).toHaveLength(1);
			expect(stderrChunks).toEqual(["Cleanup failed: db close failed"]);
		});

		it.each([false, true])(
			"lists all ten cleanup failures with action failure: %o",
			async (actionFails) => {
				const resource = defineContext("resource").setup(({ defer }) => {
					for (let index = 0; index < 10; index++) {
						defer(() => {
							throw new Error(`close ${index}`);
						});
					}
					return {};
				});
				const app = new Crust("cli").provide(resource()).action(async ({ ctx }) => {
					await ctx.resource;
					if (actionFails) {
						throw new Error("action failed");
					}
				});

				expect(await app.execute({ argv: [] })).toBe(1);
				const label = actionFails ? "Cleanup failed" : "Error";
				const expected = Array.from({ length: 10 }, (_, index) => `${label}: close ${index}`);
				if (actionFails) {
					expected.push("Error: action failed");
				}
				expect(stderrChunks.join("\n").split("\n").toSorted()).toEqual(expected.toSorted());
			},
		);

		it("renders each member of an AggregateError preparation failure", async () => {
			const app = new Crust("cli").extend(
				defineExtension("prepare").sections(() => {
					throw new AggregateError(
						[new Error("first section"), new Error("second section")],
						"Disposal failed",
					);
				}),
			);

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual(["Error: first section\nError: second section"]);
		});

		it("flattens a structural SuppressedError without native support", async () => {
			// Down-level bundles can synthesize this plain-Error shape; no instanceof is possible.
			const structural = Object.assign(new Error("An error was suppressed during disposal"), {
				name: "SuppressedError",
				error: new Error("close failed"),
				suppressed: "action failed",
			});
			const app = new Crust("cli").action(() => {
				throw structural;
			});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual(["Error: close failed\nError: action failed"]);
		});

		it("terminates on a self-referential SuppressedError with throwing getters", async () => {
			const hostile = Object.assign(new Error("hostile"), { name: "SuppressedError" });
			Object.defineProperty(hostile, "error", { value: hostile });
			Object.defineProperty(hostile, "suppressed", {
				get() {
					throw new Error("getter");
				},
			});
			const app = new Crust("cli").action(() => {
				throw hostile;
			});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toHaveLength(1);
			expect(stderrChunks[0]).toMatch(/^Error: \S/);
		});

		it("does not report cleanup failure for a self-suppressed action error", async () => {
			const error = Object.assign(new Error("container"), {
				name: "SuppressedError",
				error: new Error("body"),
			});
			Object.defineProperty(error, "suppressed", { value: error });
			const app = new Crust("cli").action(() => {
				throw error;
			});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual(["Error: body"]);
		});

		it("returns 1 when a member's message cannot be coerced to a string", async () => {
			const member = new Error("member");
			Object.defineProperty(member, "message", {
				value: {
					toString() {
						throw new Error("coercion");
					},
				},
			});
			const app = new Crust("cli").extend(
				defineExtension("prepare").sections(() => {
					throw new AggregateError([member], "aggregate");
				}),
			);

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual(["Error: [unreadable failure]"]);
		});

		it("still renders readable siblings of an unreadable member", async () => {
			const aggregate = new AggregateError([new Error("hidden"), new Error("visible")]);
			Object.defineProperty(aggregate.errors, "0", {
				get() {
					throw new Error("index getter");
				},
			});
			const suppressed = Object.assign(new Error(""), {
				name: "SuppressedError",
				suppressed: aggregate,
			});
			Object.defineProperty(suppressed, "error", {
				get() {
					throw new Error("error getter");
				},
			});
			const app = new Crust("cli").action(() => {
				throw suppressed;
			});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual([
				"Error: [unreadable failure]\nError: [unreadable failure]\nError: visible",
			]);
		});

		it.each(["deep", "wide", "unreadable"])(
			"marks truncated diagnostics for a %s failure graph",
			async (shape) => {
				let failure = new AggregateError([]);
				let memberReads = 0;
				if (shape === "deep") {
					for (let index = 0; index < 1000; index++) {
						failure = new AggregateError([failure]);
					}
				} else {
					failure.errors.length = 1_000_000;
					if (shape === "unreadable") {
						for (let index = 0; index < 256; index++) {
							Object.defineProperty(failure.errors, index, {
								get() {
									throw new Error("index getter");
								},
							});
						}
					}
					// Count member reads: the renderer must stop touching the array once its budget is spent.
					failure.errors = new Proxy(failure.errors, {
						get(target, key) {
							if (key !== "length") {
								memberReads++;
							}
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a `get` trap is handed any key, and forwarding the read indexes the array with it
							const member: unknown = target[key as keyof typeof target];
							return member;
						},
					});
				}
				const app = new Crust("cli").action(() => {
					throw failure;
				});

				expect(await app.execute({ argv: [] })).toBe(1);
				const lines = stderrChunks.join("\n").split("\n");
				expect(lines.at(-1)).toBe("Error: [additional failures omitted]");
				// Bounded well below the 1,000-deep / 1,000,000-wide fixtures, whatever the exact budget.
				expect(lines.length).toBeLessThan(1000);
				expect(memberReads).toBeLessThan(1000);
			},
		);

		it("never renders a bare label for an empty AggregateError", async () => {
			const app = new Crust("cli").action(() => {
				throw new AggregateError([], "nothing inside");
			});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual(["Error: nothing inside"]);
		});

		it("renders an ordinary error's own message even when it carries an errors array", async () => {
			const app = new Crust("cli").action(() => {
				throw Object.assign(new Error("validation failed"), {
					errors: [new Error("incidental member")],
				});
			});

			expect(await app.execute({ argv: [] })).toBe(1);
			expect(stderrChunks).toEqual(["Error: validation failed"]);
		});
	});
});

function valueApp() {
	const errors: Array<unknown> = [];
	const observer = defineExtension("observer").onError((error) => void errors.push(error));
	const app = new Crust("cli")
		.flags({
			port: { type: "number", env: "R3_PORT" },
			mode: { type: "string", choices: ["fast", "safe"], env: "R3_MODE" },
			home: { type: "url", env: "R3_HOME" },
			data: { type: "json", env: "R3_DATA" },
		})
		.args({ name: "count", type: "number" })
		.extend(observer)
		.action(() => {});
	async function execute(argv: Array<string>) {
		const stderr: Array<string> = [];
		const exitCode = await app.execute({
			argv,
			io: { stdout: { write() {} }, stderr: lineSink(stderr) },
		});
		return { exitCode, stderr: stderr.join("\n"), error: errors.at(-1) };
	}
	return { app, execute };
}

/** Every text the chain can print: each message, each `details`, and a cause that is not an `Error`. */
function printedForms(error: unknown): Array<string> {
	const forms: Array<string> = [];
	for (let current = error; current !== undefined;) {
		if (!(current instanceof Error)) {
			// A `toString` holding the sentinel shows only in `String()`, its fields only in `inspect`.
			// oxlint-disable-next-line typescript/no-base-to-string -- the default conversion is one way a cause is printed, so it is checked too.
			forms.push(String(current), inspect(current));
			break;
		}
		forms.push(current.message);
		if (current instanceof CrustError) {
			forms.push(JSON.stringify(current.details ?? {}));
		}
		current = current.cause;
	}
	return forms;
}

describe("value errors never echo the raw value", () => {
	const SECRET = "s3cr3t-sentinel";
	afterEach(() => vi.unstubAllEnvs());

	/** The sentinel is absent from every message, `details`, and cause in the chain. */
	function expectNoEcho(error: unknown): void {
		expect(error).toBeInstanceOf(CrustError);
		for (const form of printedForms(error)) {
			expect(form).not.toContain(SECRET);
		}
	}

	const echoing = (cause: unknown) => () =>
		expectNoEcho(new CrustError("PARSE", "Bad value.").withCause(cause));

	it("expectNoEcho() catches the sentinel in a non-Error cause's fields and in its default conversion", () => {
		expect(echoing({ value: SECRET })).toThrow(SECRET);
		expect(echoing({ toString: () => SECRET })).toThrow(SECRET);
		expect(echoing({ value: "other" })).not.toThrow();
	});

	it.each([
		[["--port", SECRET], "Expected a number for --port."],
		[["--mode", SECRET], "Invalid value for --mode. Expected one of: fast, safe"],
		[["--home", SECRET], "Invalid URL for --home (missing protocol — e.g. https://example.com)."],
		[["--data", SECRET], 'Invalid JSON for --data. Expected JSON such as {"k":1}'],
		[[SECRET], "Expected a number for <count>."],
	])("execute() with argv %j", async (argv, message) => {
		const { exitCode, stderr, error } = await valueApp().execute(argv);
		expect(exitCode).toBe(2);
		expect(stderr).toContain(message);
		expect(stderr).not.toContain(SECRET);
		expectNoEcho(error);
	});

	it.each([
		["R3_PORT", "Expected a number for --port (from $R3_PORT)."],
		["R3_MODE", "Invalid value for --mode (from $R3_MODE). Expected one of: fast, safe"],
		[
			"R3_HOME",
			"Invalid URL for --home (from $R3_HOME) (missing protocol — e.g. https://example.com).",
		],
		["R3_DATA", 'Invalid JSON for --data (from $R3_DATA). Expected JSON such as {"k":1}'],
	])("execute() with %s names the variable", async (variable, message) => {
		vi.stubEnv(variable, SECRET);
		const { exitCode, stderr, error } = await valueApp().execute([]);
		expect(exitCode).toBe(2);
		expect(stderr).toContain(message);
		expect(stderr).not.toContain(SECRET);
		expectNoEcho(error);
	});

	it.each([
		[{ flags: { mode: SECRET } }, "Invalid value for --mode. Expected one of: fast, safe"],
		[{ args: { count: SECRET } }, "Expected a number for <count>."],
	] as const)("run() with %j", async (input, message) => {
		const outcome = await runApp(valueApp().app, [], input as RunInputPayload);
		expect(outcome).toMatchObject({ status: "failed", error: { message } });
		if (outcome.status === "failed") {
			expectNoEcho(outcome.error);
		}
	});
});

// ──────────────────────────────────────────────────────────────────────────────
// .add() aliases
// ──────────────────────────────────────────────────────────────────────────────

describe("Crust .add() aliases", () => {
	it("resolves ctx.command to the canonical subtree object inside ctx.rootCommand", async () => {
		const seen: Array<{ command: CommandSnapshot; rootCommand: CommandSnapshot }> = [];
		const probe = defineExtension("probe").preRun(({ command, rootCommand }) => {
			seen.push({ command, rootCommand });
		});
		const app = new Crust("cli")
			.extend(probe)
			.add(
				defineCommand("issue", { aliases: ["i"] }, (issue) =>
					issue.add(
						defineCommand("list", { aliases: ["ls"] }, (list) =>
							list.action(({ command, rootCommand }) => {
								seen.push({ command, rootCommand });
							}),
						),
					),
				),
			)
			.action(({ command, rootCommand }) => {
				seen.push({ command, rootCommand });
			});

		await unwrap(runApp(app, ["i", "ls"]));
		const [hook, action] = seen;
		expect(hook?.command).toBe(action?.command);
		expect(hook?.rootCommand).toBe(action?.rootCommand);
		expect(hook?.command).toBe(hook?.rootCommand.subCommands.issue?.subCommands.list);
		expect(hook?.rootCommand.subCommands.i).toBeUndefined();
		expect(hook?.command?.meta.name).toBe("list");

		seen.length = 0;
		await unwrap(runApp(app, []));
		expect(seen).toHaveLength(2);
		for (const { command, rootCommand } of seen) {
			expect(command).toBe(rootCommand);
		}
	});
});

const invalidName = (name: string) => ({
	code: "DEFINITION",
	details: { subject: "command", name, reason: "invalid-name" },
});

describe("definition checks on config-built definitions", () => {
	/** One flags record, as `.flags()` takes it. */
	type DynamicFlags = readonly [object];
	const asDynamicFlags = ([record]: DynamicFlags): FlagsDef =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the adversarial fixtures model a flags record received from untyped JavaScript, which nothing has checked
		record as FlagsDef;
	interface NamedFlagFixture {
		readonly name: string;
		readonly type: string;
		readonly short?: string;
		readonly multiple?: boolean;
		readonly env?: string | ReadonlyArray<string>;
		readonly delimiter?: string;
	}
	// Each fixture keeps its name beside the definition, as config-built input would.
	const asFlags = (defs: ReadonlyArray<NamedFlagFixture>): FlagsDef =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above: unchecked definitions, some malformed on purpose
		Object.fromEntries(defs.map(({ name, ...def }) => [name, def])) as FlagsDef;

	it("accepts a short `=`, which `-=` still addresses", async () => {
		let seen: boolean | undefined;
		const app = new Crust("cli")
			.flags(asFlags([{ name: "eq", type: "boolean", short: "=" }]))
			.action(({ flags }) => {
				seen = flags.eq === true;
			});
		await app.execute({ argv: ["-="] });
		expect(seen).toBe(true);
	});

	it("rejects malformed .flags() records on commands, Contexts, and Extensions", () => {
		const attach = [
			(input: DynamicFlags) => new Crust("cli").flags(asDynamicFlags(input)),
			(input: DynamicFlags) => defineContext("cfg").flags(asDynamicFlags(input)),
			(input: DynamicFlags) => defineExtension("cfg-ext").flags(asDynamicFlags(input)),
		];
		const cases: Array<[DynamicFlags, string, string | undefined]> = [
			// A literal `__proto__` key sets the record's prototype instead of naming a flag.
			[[{ __proto__: { type: "string" } }], "invalid-flags", undefined],
			[[{ ["__proto__"]: { type: "string" } }], "reserved-spelling", "__proto__"],
			[[{ 2: { type: "string" } }], "integer-like-name", "2"],
			[[{ "0": { type: "string" } }], "integer-like-name", "0"],
			[[{ out: { type: "string" }, 10: { type: "string" } }], "integer-like-name", "10"],
			// Past the array-index range, matching the type-level rule.
			[[{ "4294967295": { type: "string" } }], "integer-like-name", "4294967295"],
			[[{ "a=b": { type: "string" } }], "invalid-spelling", "a=b"],
			[[{ "-x": { type: "string" } }], "invalid-spelling", "-x"],
			[[{ out: undefined }], "invalid-flags", "out"],
		];
		for (const add of attach) {
			for (const [input, reason, name] of cases) {
				expect(() => add(input), `${reason} ${String(name)}`).toThrow(
					expect.objectContaining({
						code: "DEFINITION",
						details:
							name === undefined ? { subject: "flag", reason } : { subject: "flag", name, reason },
					}),
				);
			}
		}
		expect(() =>
			defined(attach[0], "a first way to attach flags")([{ __proto__: { type: "string" } }]),
		).toThrow(/`__proto__` key/);
		// Not array indexes: they keep insertion order.
		for (const name of ["01", "2fa", "1.5"]) {
			expect(() =>
				new Crust("cli").flags(asDynamicFlags([{ [name]: { type: "string" } }])),
			).not.toThrow();
		}
		expect(() =>
			new Crust("cli").flags(
				asDynamicFlags([Object.assign(Object.create(null), { out: { type: "string" } })]),
			),
		).not.toThrow();
	});

	it("rejects empty env names and delimiters from dynamic defs", () => {
		const cases: Array<[NamedFlagFixture, string]> = [
			[{ name: "token", type: "string", env: "" }, "empty-env"],
			[{ name: "token", type: "string", env: ["TOKEN", ""] }, "empty-env"],
			[
				{ name: "tags", type: "string", multiple: true, env: "TAGS", delimiter: "" },
				"empty-delimiter",
			],
			[{ name: "tags", type: "string", multiple: true, delimiter: "" }, "empty-delimiter"],
		];
		for (const [def, reason] of cases) {
			expect(() => new Crust("cli").flags(asFlags([def]))).toThrow(
				expect.objectContaining({
					code: "DEFINITION",
					details: { subject: "flag", name: def.name, reason },
				}),
			);
		}
		expect(() =>
			new Crust("cli").flags(
				asFlags([{ name: "tags", type: "string", multiple: true, env: ["TAGS"], delimiter: "," }]),
			),
		).not.toThrow();
	});

	it("rejects child command names that are not one argv token, including .as() renames", () => {
		const dynamicName: string = "-x";
		expect(() => defineCommand(dynamicName, (cmd) => cmd)).toThrow(
			expect.objectContaining(invalidName("-x")),
		);
		expect(() => new Crust("cli").command(dynamicName, (cmd) => cmd)).toThrow(
			expect.objectContaining(invalidName("-x")),
		);
		const deploy = defineCommand("deploy", (cmd) => cmd);
		const dashedRename: string = "--deploy";
		expect(() => deploy.as(dashedRename)).toThrow(expect.objectContaining(invalidName("--deploy")));
		const spacedName: string = "my cmd";
		expect(() => defineCommand(spacedName, (cmd) => cmd)).toThrow(
			expect.objectContaining(invalidName("my cmd")),
		);
		const tabbedRename: string = "de\tploy";
		expect(() => deploy.as(tabbedRename)).toThrow(expect.objectContaining(invalidName("de\tploy")));
	});
});

describe("defineCommand from untyped callers", () => {
	// The call is dispatched on whether the second argument is a function, as JavaScript sees it.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the signature untyped JavaScript sees: any arguments after the name, which the overloads reject
	const untyped = defineCommand as (name: string, ...rest: Array<unknown>) => CommandDefinition;

	it("runs the second argument when it is a recipe, ignoring a third", async () => {
		const ran: Array<string> = [];
		const first = (c: CommandDefinitionBuilder) => c.action(() => void ran.push("first"));
		const second = (c: CommandDefinitionBuilder) => c.action(() => void ran.push("second"));
		const app = new Crust("cli").add(untyped("x", first, second));
		await app.execute({ argv: ["x"] });
		expect(ran).toEqual(["first"]);
	});

	it("accepts a recipe forwarded with an undefined third argument", async () => {
		let ran = false;
		const recipe = (c: CommandDefinitionBuilder) =>
			c.action(() => {
				ran = true;
			});
		await new Crust("cli").add(untyped("x", recipe, undefined)).execute({ argv: ["x"] });
		expect(ran).toBe(true);
	});

	it("checks a config's aliases when the recipe is missing", () => {
		expect(() => untyped("x", { aliases: ["-bad"] })).toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				details: expect.objectContaining({ reason: "invalid-alias" }),
			}),
		);
	});
});
