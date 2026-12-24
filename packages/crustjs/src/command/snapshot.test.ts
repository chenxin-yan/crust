import { describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { defined, extraKeys, extraValues, makeNode, throughJson } from "../../tests/helpers.ts";
import { defineExtension } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { FlagsDef } from "../types.ts";
import { commandInputSchema } from "./command-input.ts";
import { Crust, defineCommand } from "./crust.ts";
import { snapshot as snapshotApp } from "./invocation.ts";
import { createCommandNode, registerFlag } from "./node.ts";
import { run } from "./run-invocation.ts";
import { snapshotCommand } from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";

function buildTree() {
	const sub = createCommandNode("build");
	sub.meta.aliases = ["b"];
	sub.meta.hidden = true;
	const root = makeNode({ meta: "cli", subCommands: { build: sub } });
	root.args = [
		{
			name: "file",
			type: "string",
			required: true,
			parse: (s: string) => s.toUpperCase(),
		},
	];
	registerFlag(
		root,
		"verbose",
		{ type: "boolean", short: "v", description: "Verbose output" },
		"local",
	);
	registerFlag(
		root,
		"endpoint",
		{ type: "url", default: new URL("https://example.com/") },
		"local",
	);
	registerFlag(
		root,
		"mirrors",
		{
			type: "url",
			multiple: true,
			default: [new URL("https://a.example/"), new URL("https://b.example/")],
		},
		"local",
	);
	root.run = () => {};

	return root;
}

async function snapshotWithFlags(flags: FlagsDef) {
	const app = new Crust("cli")
		.flags(flags)
		.command("ls", (cmd) => cmd.action(({ rootCommand }) => rootCommand));
	const outcome = await run(app, ["ls"]);
	if (outcome.status !== "completed") {
		throw new Error("Expected the ls action to return the root snapshot");
	}
	return outcome.result;
}

describe("snapshotCommand", () => {
	it("gives its records no prototype, so a name like `constructor` reads nothing inherited", async () => {
		const group = { type: "exclusive", flags: { quiet: { type: "boolean" } } } as const;
		const snapshots = [
			snapshotCommand(buildTree()),
			await snapshotWithFlags({ level: group }),
			// A mutable default keeps the projection local to the invocation.
			await snapshotWithFlags({
				level: group,
				home: { type: "url", default: new URL("https://a.example/") },
			}),
		];
		// A `string` key reads the record; a literal one reads what TypeScript knows of `Object.prototype`.
		const inherited: string = "toString";
		for (const snapshot of snapshots) {
			const children = snapshot.subCommands;
			expect(snapshot.subCommands).toBe(children);
			expect(Object.isFrozen(children)).toBe(true);
			expect(children.constructor).toBeUndefined();
			expect(snapshot.flags.constructor).toBeUndefined();
			const child = defined(Object.values(children)[0], "a child snapshot");
			expect(child.flags[inherited]).toBeUndefined();
		}
		const level = defined(snapshots[1]?.flags.level?.flags, "the exclusive group's members");
		expect(level.constructor).toBeUndefined();
	});

	it("projects the input JSON Schema of schema-backed args and flags, not the schema", async () => {
		const opaque = {
			"~standard": {
				version: 1 as const,
				vendor: "test",
				validate: (value: unknown) => ({ value }),
			},
		};
		const snapshot = await snapshotApp(
			new Crust("cli")
				.args({ name: "level", schema: z.enum(["low", "high"]) })
				.flags({
					port: { type: "string", schema: z.coerce.number() },
					mode: { type: "string", schema: opaque },
					plain: { type: "string" },
				})
				.action(() => {}),
		);

		expect(snapshot.args[0]).toEqual({
			name: "level",
			required: true,
			inputSchema: {
				$schema: "https://json-schema.org/draft/2020-12/schema",
				type: "string",
				enum: ["low", "high"],
			},
		});
		expect(snapshot.flags.port?.inputSchema).toMatchObject({ type: "number" });
		expect(snapshot.flags.mode).not.toHaveProperty("inputSchema");
		// A schema that rejects a missing value makes it required; one that accepts it does not.
		expect(snapshot.flags.port?.required).toBe(true);
		expect(snapshot.flags.mode).not.toHaveProperty("required");
		expect(snapshot.flags.plain).not.toHaveProperty("inputSchema");
		expect(throughJson(snapshot).args).toEqual(snapshot.args);
	});

	it("checks a delimited schema against omission, not an explicit empty array", async () => {
		const schema = z.array(z.string());
		const app = new Crust("cli")
			.args(
				{ name: "files", variadic: true, schema },
				{ name: "extra", variadic: "afterDoubleDash", schema },
			)
			.action(({ args }) => args);
		expect(commandInputSchema(await snapshotApp(app), []).required).toEqual(["extra"]);
		expect(await run(app, [])).toMatchObject({ status: "failed", error: { code: "VALIDATION" } });
		expect(await run(app, [], { args: { extra: [] } })).toMatchObject({
			status: "completed",
			result: { files: [], extra: [] },
		});
	});

	it("shows a schema that validates asynchronously or throws on a missing value as optional", async () => {
		const standard = { version: 1 as const, vendor: "test" };
		const snapshot = await snapshotApp(
			new Crust("cli")
				.flags({
					later: {
						type: "string",
						schema: {
							"~standard": {
								...standard,
								validate: async () => ({ issues: [{ message: "missing" }] }),
							},
						},
					},
					broken: {
						type: "string",
						schema: {
							"~standard": {
								...standard,
								validate: () => {
									throw new Error("boom");
								},
							},
						},
					},
				})
				.action(() => {}),
		);

		expect(snapshot.flags.later).not.toHaveProperty("required");
		expect(snapshot.flags.broken).not.toHaveProperty("required");
	});

	it("calls no schema with a missing value when an action reads only command metadata", async () => {
		const seen: Array<unknown> = [];
		const app = new Crust("cli")
			.flags({
				tag: {
					type: "string",
					schema: {
						"~standard": {
							version: 1 as const,
							vendor: "test",
							validate: (value: unknown) => {
								seen.push(value);
								return typeof value === "string" ? { value } : { issues: [{ message: "missing" }] };
							},
						},
					},
				},
				endpoint: { type: "url", default: new URL("https://a.example") },
			})
			.action(({ command }) => command.meta.name);

		expect(await run(app, [], { flags: { tag: "real" } })).toMatchObject({
			status: "completed",
			result: "cli",
		});
		expect(seen).toEqual(["real"]);
	});

	it("is serializable: no functions, URL defaults become strings", () => {
		const snapshot = snapshotCommand(buildTree());

		expect(snapshot.flags.endpoint?.default).toBe("https://example.com/");
		expect(snapshot.flags.mirrors?.default).toEqual(["https://a.example/", "https://b.example/"]);
		expect(Object.isFrozen(snapshot.flags.mirrors?.default)).toBe(true);
		// Round-trips through structuredClone (throws on functions)
		const clone = structuredClone(snapshot);
		expect(clone.args[0]?.name).toBe("file");
		expect("parse" in defined(clone.args[0], "a first argument")).toBe(false);
	});

	it("keeps env names and the delimiter without leaking values", ({ onTestFinished }) => {
		onTestFinished(() => {
			vi.unstubAllEnvs();
		});
		vi.stubEnv("HOME", "private-home-sentinel");
		const root = createCommandNode("cli");
		registerFlag(root, "token", { type: "string", env: "HOME", required: true }, "local");
		const env: [string, string] = ["CLI_TAGS", "TAGS"];
		registerFlag(root, "tags", { type: "string", multiple: true, env, delimiter: "," }, "local");
		env[0] = "CHANGED";
		const snapshot = snapshotCommand(root);

		expect(snapshot.flags.token).toEqual({
			type: "string",
			required: true,
			negatable: false,
			env: "HOME",
		});
		expect(snapshot.flags.tags).toMatchObject({ env: ["CLI_TAGS", "TAGS"], delimiter: "," });
		expect(Object.isFrozen(snapshot.flags.tags?.env)).toBe(true);
		expect(JSON.stringify(snapshot)).not.toContain("private-home-sentinel");
	});

	it("projects hidden, deprecated, and an exclusive group's members", async () => {
		const snapshot = await snapshotApp(
			new Crust("cli")
				.flags({
					old: { type: "string", hidden: true, deprecated: "Use --new.", requires: ["scope"] },
					scope: {
						type: "exclusive",
						required: true,
						flags: { "org-id": { type: "string", short: "o" }, all: { type: "boolean" } },
					},
				})
				.add(defineCommand("scan", { deprecated: "Use `scout`." }, (c) => c.action(() => {}))),
		);
		expect(snapshot.flags).toEqual({
			old: {
				type: "string",
				negatable: false,
				hidden: true,
				deprecated: "Use --new.",
			},
			scope: {
				type: "exclusive",
				required: true,
				negatable: false,
				flags: {
					"org-id": { type: "string", short: "o", negatable: false },
					all: { type: "boolean", negatable: false },
				},
			},
		});
		expect(Object.isFrozen(snapshot.flags.scope?.flags)).toBe(true);
		expect(snapshot.subCommands.scan?.meta.deprecated).toBe("Use `scout`.");
	});

	it("marks the commands and flags an Extension contributes with its id", async () => {
		const tooling = "tooling";
		const app = new Crust("cli")
			.flags({ verbose: { type: "boolean" } })
			.extend(
				defineExtension(tooling)
					.globalFlags({ trace: { type: "boolean" } })
					.flags({ root: { type: "boolean" } })
					.add(
						defineCommand("manage", (command) =>
							command.command("sub", (sub) => sub.action(() => {})),
						),
					),
			)
			.add(defineCommand("build", (command) => command.action(() => {})));
		const snapshot = await snapshotApp(app);
		expect(snapshot.extension).toBeUndefined();
		expect(snapshot.flags.verbose?.extension).toBeUndefined();
		expect(snapshot.flags.root?.extension).toBe(tooling);
		const { build, manage } = snapshot.subCommands;
		expect(build?.extension).toBeUndefined();
		expect(build?.flags.trace?.extension).toBe(tooling);
		expect(manage?.extension).toBe(tooling);
		expect(manage?.subCommands.sub?.extension).toBe(tooling);
	});

	it("is deeply frozen", () => {
		const snapshot = snapshotCommand(buildTree());

		expect(Object.isFrozen(snapshot)).toBe(true);
		expect(Object.isFrozen(snapshot.meta)).toBe(true);
		expect(Object.isFrozen(snapshot.args)).toBe(true);
		expect(Object.isFrozen(snapshot.flags)).toBe(true);
		expect(Object.isFrozen(defined(snapshot.flags.verbose, "the verbose flag"))).toBe(true);
		expect(Object.isFrozen(snapshot.subCommands)).toBe(true);
		expect(Object.isFrozen(defined(snapshot.subCommands.build, "the build command"))).toBe(true);
	});
});

const complete = () => ["a", "b"];

describe("keys packages add", () => {
	const flag = {
		type: "string" as const,
		...extraValues({ complete }),
		choices: ["a", "b"],
	};

	it("passes them through to the snapshot unchanged, and never copies the keys core reads", () => {
		const root = createCommandNode("cli");
		root.meta = { name: "cli", mcp: { readOnly: true } } as typeof root.meta;
		root.args = [{ name: "file", type: "string", ...extraValues({ complete }) }];
		registerFlag(root, "mode", flag, "local");
		registerFlag(
			root,
			"scope",
			{ type: "exclusive", flags: { org: flag }, ...extraValues({ complete }) },
			"local",
		);
		const snapshot = snapshotCommand(root);
		expect(snapshot.meta).toEqual({ name: "cli", mcp: { readOnly: true } });
		expect(snapshot.args).toEqual([{ name: "file", type: "string", complete }]);
		expect(snapshot.flags.mode).toEqual({
			type: "string",
			choices: ["a", "b"],
			negatable: false,
			complete,
		});
		expect(snapshot.flags.scope?.flags?.org).toMatchObject({ complete });
		expect(snapshot.flags.scope).toMatchObject({ complete });
	});

	it("passes them through on lazily projected children and Extension commands", async () => {
		const command = defineCommand("deploy", extraValues({ mcp: false }), (c) =>
			c.flags({ mode: flag }).action(() => {}),
		);
		const tool = defineExtension("tool").add(
			defineCommand("serve", extraValues({ mcp: false }), (c) => c.action(() => {})),
		);
		const seen: Array<unknown> = [];
		const app = new Crust("cli")
			.extend(
				tool,
				// Owns the keys, so the definition check passes.
				defineExtension("owner")
					.owns(...extraKeys("mcp", "complete"))
					.postRun(({ rootCommand }) => {
						const { meta, flags } = defined(rootCommand.subCommands.deploy, "the deploy command");
						const mode = defined(flags.mode, "the mode flag");
						seen.push(
							"mcp" in meta ? meta.mcp : undefined,
							"complete" in mode ? mode.complete : undefined,
						);
					}),
			)
			.add(command)
			.action(() => {});
		const snapshot = await snapshotApp(app);
		expect(snapshot.subCommands.deploy?.meta).toMatchObject({ mcp: false });
		expect(snapshot.subCommands.serve?.meta).toMatchObject({ mcp: false });
		await run(app, []);
		expect(seen).toEqual([false, complete]);
	});

	it("leaves an argument's key alone when a flag field has its name", async () => {
		const env = { hint: "local" };
		const owned = { env, aliases: "abc", negatable: false, deprecated: "x" };
		const app = new Crust("cli")
			.extend(defineExtension("owner").owns(...extraKeys(...Object.keys(owned))))
			.args({ name: "file", type: "string", required: true, ...extraValues(owned) })
			.action(() => {});
		const snapshot = await snapshotApp(app);
		expect(snapshot.args[0]).toEqual({ name: "file", type: "string", required: true, ...owned });
		expect(commandInputSchema(snapshot, [])).toEqual({
			type: "object",
			properties: { file: { type: "string" } },
			required: ["file"],
		});
	});

	it("keeps a key named `__proto__` as a field, not the prototype", () => {
		const root = createCommandNode("cli");
		const extra: object = JSON.parse('{"__proto__": {"injected": true}}');
		root.args = [{ name: "file", type: "string", ...extra }];
		registerFlag(root, "mode", { type: "string", ...extra }, "local");
		const snapshot = snapshotCommand(root);
		for (const def of [
			defined(snapshot.args[0], "a first argument"),
			defined(snapshot.flags.mode, "the mode flag"),
		]) {
			expect(Object.getPrototypeOf(def)).toBe(Object.prototype);
			expect(Object.hasOwn(def, "__proto__")).toBe(true);
			expect("injected" in def).toBe(false);
		}
	});
});

describe("command metadata sections", () => {
	// A built CLI pays for a section only when its documentation is read; from source a mistake in
	// one still shows on any run.
	it("evaluates Extension sections on every source run, and in a built CLI when they are first read", async () => {
		let calls = 0;
		const read: Array<unknown> = [];
		const docs = defineExtension("docs")
			.flags({ docs: { type: "boolean" } })
			.handle("docs", (ctx) => void read.push(ctx.rootCommand.meta.sections))
			.sections(() => {
				calls += 1;
				return [{ command: [], title: "Notes", body: "Body" }];
			});
		const app = () => new Crust("cli").extend(docs).action(() => {});
		await run(app(), []);
		expect(calls).toBe(1);

		vi.stubGlobal("__CRUST_BUILT__", true);
		try {
			const built = app();
			await run(built, []);
			await run(built, []);
			expect(calls).toBe(1);
			await run(built, [], { flags: { docs: true } });
			expect(read).toEqual([[{ title: "Notes", body: "Body" }]]);
			expect((await snapshotApp(built)).meta.sections).toEqual([{ title: "Notes", body: "Body" }]);
			// Once for the application, however often its documentation is read.
			expect(calls).toBe(2);

			// A read that fails leaves nothing behind, so the next one starts clean.
			let attempt = 0;
			const flaky = defineExtension("flaky").sections(() => {
				attempt += 1;
				if (attempt === 1) {
					throw new Error("not readable yet");
				}
				// A built CLI does not explain a path it cannot resolve, but must still stop at it.
				return [{ command: attempt === 2 ? ["missing"] : [], title: "Late", body: "Body" }];
			});
			const retried = new Crust("cli").extend(docs, flaky).action(() => {});
			await expect(snapshotApp(retried)).rejects.toThrow("not readable yet");
			await expect(snapshotApp(retried)).rejects.toThrow("section target");
			expect((await snapshotApp(retried)).meta.sections).toEqual([
				{ title: "Notes", body: "Body" },
				{ title: "Late", body: "Body" },
			]);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("appends targeted Extension sections after authored sections in registration order", async () => {
		const first = defineExtension("first").sections((snapshot) => {
			expect(snapshot.meta.sections).toEqual([{ title: "Root guide", body: "Root body" }]);
			expect(snapshot.subCommands.build).toBeDefined();
			expect(snapshot.subCommands.generated).toBeDefined();
			return [
				{ command: [], title: "First root", body: "First body" },
				{ command: ["build"], title: "First build", body: "Build body" },
				{
					command: ["generated"],
					title: "Generated guide",
					body: "Generated body",
				},
			];
		});
		const second = defineExtension("second")
			.add(defineCommand("generated", (command) => command))
			.sections(() => [{ command: [], title: "Second root", body: "Second body" }]);
		const app = new Crust("cli", {
			sections: [{ title: "Root guide", body: "Root body" }],
		})
			.extend(first)
			.extend(second)
			.add(
				defineCommand(
					"build",
					{ sections: [{ title: "Build guide", body: "Authored body" }] },
					(command) => command.action(() => {}),
				),
			);

		const snapshot = await snapshotApp(app);

		expect(snapshot.meta.sections).toEqual([
			{ title: "Root guide", body: "Root body" },
			{ title: "First root", body: "First body" },
			{ title: "Second root", body: "Second body" },
		]);
		expect(snapshot.subCommands.build?.meta.sections).toEqual([
			{ title: "Build guide", body: "Authored body" },
			{ title: "First build", body: "Build body" },
		]);
		expect(snapshot.subCommands.generated?.meta.sections).toEqual([
			{ title: "Generated guide", body: "Generated body" },
		]);
		expect(Object.isFrozen(snapshot.meta.sections)).toBe(true);
		expect(Object.isFrozen(snapshot.meta.sections?.[0])).toBe(true);
		expect(() => structuredClone(snapshot)).not.toThrow();
	});

	it("keeps callback-free trees authored and shares one pre-contribution snapshot across callbacks", async () => {
		const authored = [{ title: "Root guide", body: "Root body" }];
		const seen: Array<CommandSnapshot> = [];
		const contribute = (name: string) =>
			defineExtension(name).sections((snapshot) => {
				seen.push(snapshot);
				return [{ command: [], title: name, body: `${name} body` }];
			});
		const plain = new Crust("cli", { sections: authored })
			.extend(defineExtension("silent").flags({ extra: { type: "boolean" } }))
			.add(defineCommand("build", (command) => command.action(() => {})));
		const contributed = plain.extend(contribute("first")).extend(contribute("second"));

		// No callback: the snapshot is purely authored.
		const plainSnapshot = await snapshotApp(plain);
		expect(plainSnapshot.meta.sections).toEqual(authored);
		expect(plainSnapshot.flags.extra?.type).toBe("boolean");

		// Callbacks: each one receives the same pre-contribution snapshot; derived builders stay isolated.
		const contributedSnapshot = await snapshotApp(contributed);
		expect(seen).toHaveLength(2);
		expect(seen[1]).toBe(seen[0]);
		expect(seen[0]?.meta.sections).toEqual(authored);
		expect(seen[0]?.flags.extra?.type).toBe("boolean");
		expect(contributedSnapshot.meta.sections).toEqual([
			...authored,
			{ title: "first", body: "first body" },
			{ title: "second", body: "second body" },
		]);
		expect((await snapshotApp(plain)).meta.sections).toEqual(authored);
	});

	it("normalizes object and mixed section consumers for authored and contributed sections", async () => {
		const agentDocs = defineExtension("agent-docs");
		const terminal = "terminal";
		const app = new Crust("cli")
			.add(
				defineCommand(
					"build",
					{
						sections: [{ title: "Agent notes", body: "Agent body", only: [agentDocs] }],
					},
					(command) => command,
				),
			)
			.extend(
				defineExtension("docs").sections(() => [
					{
						command: ["build"],
						title: "Human notes",
						body: "Human body",
						except: [agentDocs.id, { id: terminal }],
					},
				]),
			);

		const snapshot = await snapshotApp(app);
		const sections = snapshot.subCommands.build?.meta.sections;

		expect(sections).toEqual([
			{ title: "Agent notes", body: "Agent body", only: [agentDocs.id] },
			{ title: "Human notes", body: "Human body", except: [agentDocs.id, terminal] },
		]);
		expect(Object.isFrozen(sections?.[0]?.only)).toBe(true);
		const clonedSections = structuredClone(snapshot).subCommands.build?.meta.sections;
		expect(clonedSections?.[0]?.only).toEqual([agentDocs.id]);
		expect(clonedSections?.[1]?.except).toEqual([agentDocs.id, terminal]);
	});

	it("rejects unknown and aliased contribution paths", async () => {
		for (const command of [["missing"], ["b"], ["constructor"], ["__proto__"], ["toString"]]) {
			const app = new Crust("cli")
				.extend(defineExtension("docs").sections(() => [{ command, title: "Notes", body: "Body" }]))
				.add(defineCommand("build", { aliases: ["b"] }, (builder) => builder));

			const rejection = {
				code: "DEFINITION",
				details: {
					subject: "extension",
					name: "docs",
					reason: "invalid-section-path",
				},
			};
			await expect(snapshotApp(app)).rejects.toMatchObject(rejection);
			// Contributions are validated at preparation, so an ordinary run fails too.
			expect(await run(app, ["build"])).toMatchObject({ status: "failed", error: rejection });
		}
	});

	it("prepares only the routed path when an Extension contributes sections", async () => {
		const configured: Array<string> = [];
		const failure = new Error("broken recipe");
		const app = new Crust("cli")
			.extend(
				defineExtension("docs").sections((snapshot) => [
					{ command: ["good"], title: "About", body: snapshot.meta.name },
				]),
			)
			.add(
				defineCommand("good", (c) => {
					configured.push("good");
					return c.action(({ command }) => command.meta.sections);
				}),
				defineCommand("bad", () => {
					configured.push("bad");
					throw failure;
				}),
			);

		expect(await run(app, ["good"])).toMatchObject({
			status: "completed",
			result: [{ title: "About", body: "cli" }],
		});
		expect(configured).toEqual(["good"]);
		await expect(snapshotApp(app)).rejects.toBe(failure);
	});

	it("keeps Extension sections out of the authored snapshot, even when read later", async () => {
		let authored: CommandSnapshot | undefined;
		const seen: Array<CommandSnapshot> = [];
		const app = new Crust("cli", { sections: [{ title: "Root guide", body: "Root body" }] })
			.extend(
				defineExtension("docs")
					.sections((snapshot) => {
						authored = snapshot;
						return [
							{ command: [], title: "Root extra", body: "x" },
							{ command: ["build"], title: "Build extra", body: "y" },
						];
					})
					.preRun((ctx) => {
						seen.push(ctx.rootCommand);
					}),
			)
			.add(defineCommand("build", (command) => command.action(() => {})));

		// Twice: the second run may reuse projections across invocations.
		await run(app, ["build"]);
		await run(app, ["build"]);

		expect(seen).toHaveLength(2);
		for (const root of seen) {
			expect(root.meta.sections?.map(({ title }) => title)).toEqual(["Root guide", "Root extra"]);
			expect(root.subCommands.build?.meta.sections).toEqual([{ title: "Build extra", body: "y" }]);
		}
		expect(authored?.meta.sections).toEqual([{ title: "Root guide", body: "Root body" }]);
		expect(authored?.subCommands.build?.meta.sections).toBeUndefined();

		// A childless root is fully built at preparation, so it is eligible for shared projections.
		const solo = new Crust("solo").extend(
			defineExtension("docs")
				.sections(() => [{ command: [], title: "Root extra", body: "x" }])
				.setup((ctx) => {
					seen.push(ctx.rootCommand);
				}),
		);
		await run(solo, []);
		expect(seen.at(-1)?.meta.sections).toEqual([{ title: "Root extra", body: "x" }]);
	});

	it("rejects malformed authored section data", () => {
		const badSections = [[{ title: "   ", body: "Body" }], [{ title: "Notes", body: "" }]];
		for (const sections of badSections) {
			expect(() => new Crust("cli", { sections })).toThrow(
				expect.objectContaining({
					code: "DEFINITION",
					details: {
						subject: "command",
						name: "cli",
						reason: "invalid-sections",
					},
				}),
			);
		}
	});

	it("rejects CR/LF in authored and contributed section titles", async () => {
		expect(
			() => new Crust("cli", { sections: [{ title: "Injected\nheading", body: "Body" }] }),
		).toThrow(CrustError);
		const contributed = new Crust("cli").extend(
			defineExtension("docs").sections(() => [
				{ command: [], title: "Injected\rheading", body: "Body" },
			]),
		);

		await expect(snapshotApp(contributed)).rejects.toMatchObject({
			code: "DEFINITION",
			details: {
				subject: "extension",
				name: "docs",
				reason: "invalid-sections",
			},
		});
	});
});
