import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { defineCommand, defineContext, defineExtension } from "../index.ts";
import { Crust } from "./crust.ts";
import type { AnyCrust } from "./crust.ts";
import {
	buildCommandDocumentation,
	formatDefault,
	formatDescription,
	listedChildren,
	markdownCodeSpan,
	sharedInheritedFlags,
} from "./documentation.ts";
import type { CommandSnapshot } from "./snapshot.ts";

async function docs(app: AnyCrust) {
	return buildCommandDocumentation(await app.snapshot());
}

describe("formatDescription", () => {
	it("formats descriptions, defaults, and choices", () => {
		expect(formatDefault(["json", "text"])).toBe("json, text");
		expect(formatDefault("json")).toBe('"json"');
		expect(
			formatDescription({
				description: "Output",
				default: ["json", "text"],
				choices: ["pretty", "compact"],
			}),
		).toBe("Output [default: json, text] [choices: pretty, compact]");
		expect(formatDescription({ default: Number.POSITIVE_INFINITY })).toBe("[default: Infinity]");
		expect(formatDescription({ description: "Tags", default: [] })).toBe("Tags");
		expect(
			formatDescription({ description: "Output", default: "json" }, (text) => `<${text}>`),
		).toBe('Output <[default: "json"]>');
	});

	it("renders the env variable name directly after the description", () => {
		expect(formatDescription({ description: "Token", env: "APP_TOKEN" })).toBe(
			"Token [env: APP_TOKEN]",
		);
		expect(
			formatDescription(
				{ description: "Mode", default: "dev", choices: ["dev", "prod"], env: "APP_MODE" },
				(t) => `<${t}>`,
			),
		).toBe('Mode <[env: APP_MODE]> <[default: "dev"]> <[choices: dev, prod]>');
		expect(formatDescription({ env: "APP_TOKEN" })).toBe("[env: APP_TOKEN]");
	});

	it("puts the deprecation first among the annotations", () => {
		expect(
			formatDescription({ description: "Old", default: "x", env: "OLD", deprecated: "Use --new." }),
		).toBe('Old [deprecated: Use --new.] [env: OLD] [default: "x"]');
	});
});

describe("markdownCodeSpan", () => {
	it("fences text with one backtick more than its longest run of them", () => {
		expect(markdownCodeSpan("--out")).toBe("`--out`");
		expect(markdownCodeSpan("a`b")).toBe("``a`b``");
		expect(markdownCodeSpan("c``d")).toBe("```c``d```");
	});

	it("pads text that CommonMark would otherwise misread at its ends", () => {
		expect(markdownCodeSpan("`a")).toBe("`` `a ``");
		expect(markdownCodeSpan("a`")).toBe("`` a` ``");
		expect(markdownCodeSpan(" a ")).toBe("`  a  `");
		expect(markdownCodeSpan(" a")).toBe("` a`");
		expect(markdownCodeSpan(" ")).toBe("` `");
	});
});

describe("buildCommandDocumentation", () => {
	it("builds usage and arg tokens", async () => {
		const model = await docs(
			new Crust("app")
				.args(
					{ name: "file", type: "string", required: true },
					{ name: "rest", type: "string", variadic: true },
				)
				.flags({ verbose: { type: "boolean" } })
				.action(() => {}),
		);
		expect(model.usage).toBe("app <file> [rest...] [options]");
		expect(model.args.map((arg) => arg.token)).toEqual(["<file>", "[rest...]"]);
		expect(model.usageSegments).toEqual([
			{ kind: "path", text: "app" },
			{ kind: "arg", text: "<file>", required: true },
			{ kind: "arg", text: "[rest...]", required: false },
			{ kind: "options", text: "[options]" },
		]);
	});

	it("documents a required arg or flag with a default as optional, like the parser", async () => {
		const model = await docs(
			new Crust("app")
				.args({ name: "target", type: "string", required: true, default: "prod" })
				.flags({ region: { type: "string", required: true, default: "us" } })
				.action(() => {}),
		);
		expect(model.usage).toBe("app [target] [options]");
		expect(model.args).toMatchObject([{ token: "[target]", required: false }]);
		expect(model.flags).toMatchObject([{ name: "region", required: false }]);
	});

	it('renders an "afterDoubleDash" arg after -- and [options], like clap\'s last', async () => {
		const run = await docs(
			new Crust("run")
				.flags({ watch: { type: "boolean" } })
				.args(
					{ name: "task", type: "string", required: true },
					{ name: "pkgs", type: "string", variadic: true },
					{ name: "extra", type: "string", variadic: "afterDoubleDash" },
				)
				.action(() => {}),
		);
		expect(run.usage).toBe("run <task> [pkgs...] [options] [-- <extra>...]");
		expect(run.args.map((arg) => [arg.token, arg.variadic])).toEqual([
			["<task>", false],
			["[pkgs...]", true],
			["[-- <extra>...]", "afterDoubleDash"],
		]);
		const exec = await docs(
			new Crust("exec")
				.args({ name: "command", type: "string", required: true, variadic: "afterDoubleDash" })
				.action(() => {}),
		);
		expect(exec.usage).toBe("exec -- <command>...");
	});

	it('puts [options] before every arg of a command with a "passthrough" arg', async () => {
		const run = await docs(
			new Crust("run")
				.flags({ rm: { type: "boolean" } })
				.args(
					{ name: "image", type: "string", required: true },
					{ name: "command", type: "string", variadic: "passthrough" },
				)
				.action(() => {}),
		);
		expect(run.usage).toBe("run [options] <image> [command...]");
		expect(run.args.map((arg) => arg.variadic)).toEqual([false, "passthrough"]);
	});

	it("uses explicit usage unchanged", async () => {
		const model = await docs(new Crust("app", { usage: "app FILE" }).action(() => {}));
		expect(model.usage).toBe("app FILE");
		expect(model.usageSegments).toEqual([{ kind: "custom", text: "app FILE" }]);
	});

	it("omits hidden commands while traversing the full visible tree", async () => {
		const model = await docs(
			new Crust("app")
				.add(
					defineCommand("visible", (command) =>
						command.add(defineCommand("nested", (child) => child.action(() => {}))),
					),
				)
				.add(defineCommand("hidden", { hidden: true }, (command) => command.action(() => {}))),
		);
		expect(model.children.map((child) => child.name)).toEqual(["visible"]);
		expect(model.children[0]?.children[0]?.path).toEqual(["app", "visible", "nested"]);
		expect(model.usage).toBe("app <command>");
	});

	it("adds <command> to the usage only when a child is listed", async () => {
		const leaf = (name: string, hidden?: true) =>
			defineCommand(name, hidden ? { hidden } : {}, (command) => command.action(() => {}));
		const onlyHidden = await docs(new Crust("app").add(leaf("a", true), leaf("b", true)));
		expect(onlyHidden.usage).toBe("app");
		const listedAfterHidden = await docs(new Crust("app").add(leaf("a", true), leaf("b")));
		expect(listedAfterHidden.usage).toBe("app <command>");
	});

	it("pairs each entry with the snapshot it documents", async () => {
		const snapshot = await new Crust("app")
			.add(
				defineCommand("remote", (command) =>
					command.add(defineCommand("add", (child) => child.action(() => {}))),
				),
			)
			.snapshot();
		const model = buildCommandDocumentation(snapshot);
		const remote = snapshot.subCommands.remote;
		expect(model.snapshot).toBe(snapshot);
		expect(model.children[0]?.snapshot).toBe(remote);
		expect(model.children[0]?.children[0]?.snapshot).toBe(remote?.subCommands.add);
	});

	it("keeps the snapshot out of serialization, so a hidden lazy child is never built", async () => {
		let root: CommandSnapshot | undefined;
		const app = new Crust("app")
			.add(
				defineCommand("secret", { hidden: true }, () => {
					throw new Error("the hidden recipe ran");
				}),
			)
			.action(({ rootCommand }) => {
				root = rootCommand;
			});
		await app.run([]);
		if (root === undefined) {
			throw new Error("the action did not run");
		}
		const model = buildCommandDocumentation(root);

		const json = JSON.stringify(model);

		expect(json).not.toContain("secret");
		expect(Object.keys(model)).not.toContain("snapshot");
		expect({ ...model }).not.toHaveProperty("snapshot");
		expect(model.snapshot).toBe(root);
	});

	it("lists negations only for a flag with default: true", async () => {
		const model = await docs(
			new Crust("app")
				.flags({
					color: { type: "boolean", short: "c", aliases: ["colour"], default: true },
					help: { type: "boolean" },
					trace: { type: "boolean", negatable: true },
				})
				.action(() => {}),
		);
		expect(model.flags[0]).toMatchObject({
			name: "color",
			negatable: true,
			spellings: ["-c", "--color", "--colour", "--no-color", "--no-colour"],
		});
		expect(model.flags[1]).toMatchObject({ negatable: false, spellings: ["--help"] });
		// Accepted, but help does not offer it.
		expect(model.flags[2]).toMatchObject({ negatable: true, spellings: ["--trace"] });
	});

	it("marks a count flag and a multiple flag repeatable, and a plain flag not", async () => {
		const model = await docs(
			new Crust("app")
				.flags({
					verbose: { type: "count" },
					tag: { type: "string", multiple: true },
					out: { type: "string" },
				})
				.action(() => {}),
		);
		expect(model.flags.map((flag) => [flag.name, flag.multiple, flag.repeatable])).toEqual([
			["verbose", false, true],
			["tag", true, true],
			["out", false, false],
		]);
	});

	it("leaves hidden flags out, and marks deprecated flags and commands", async () => {
		const model = await docs(
			new Crust("app")
				.flags({
					secret: { type: "string", hidden: true },
					old: { type: "string", deprecated: "Use --new.", hidden: true },
					legacy: { type: "boolean", deprecated: "Use --modern." },
				})
				.add(defineCommand("scan", { deprecated: "Use `scout`." }, (c) => c.action(() => {})))
				.action(() => {}),
		);
		expect(model.flags.map((flag) => [flag.name, flag.deprecated])).toEqual([
			["legacy", "Use --modern."],
		]);
		expect(model.children[0]).toMatchObject({ name: "scan", deprecated: "Use `scout`." });
	});

	it("lists an exclusive group's members as flags and shows the group in usage", async () => {
		const model = await docs(
			new Crust("app")
				.args({ name: "service", type: "string", required: true })
				.flags({
					scope: {
						type: "exclusive",
						required: true,
						flags: {
							"org-id": { type: "string", short: "o" },
							all: { type: "boolean" },
							legacy: { type: "string", hidden: true },
						},
					},
					format: {
						type: "exclusive",
						flags: { json: { type: "boolean" }, limit: { type: "integer" } },
					},
				})
				.action(() => {}),
		);
		expect(model.usage).toBe(
			"app <service> (--org-id <string> | --all) [--json | --limit <integer>]",
		);
		expect(model.usageSegments.slice(2)).toEqual([
			{ kind: "exclusive", text: "(--org-id <string> | --all)", required: true },
			{ kind: "exclusive", text: "[--json | --limit <integer>]", required: false },
		]);
		expect(model.flags.map(({ name, group, spellings }) => [name, group, spellings])).toEqual([
			["org-id", "scope", ["-o", "--org-id"]],
			["all", "scope", ["--all"]],
			["json", "format", ["--json"]],
			["limit", "format", ["--limit"]],
		]);
		// Other flags still show `[options]`.
		const withOptions = await docs(
			new Crust("app")
				.flags({
					scope: { type: "exclusive", flags: { all: { type: "boolean" } } },
					verbose: { type: "boolean" },
				})
				.action(() => {}),
		);
		expect(withOptions.usage).toBe("app [--all] [options]");
	});

	it("lists the single-dash form of one-character long spellings after the short", async () => {
		const model = await docs(
			new Crust("app")
				.flags({
					port: { type: "number", short: "p", aliases: ["P", "listen"] },
					q: { type: "boolean", aliases: ["Q"], default: true },
					"🔥": { type: "boolean", aliases: ["🚀", "fire"] },
				})
				.action(() => {}),
		);
		expect(model.flags.map((flag) => flag.spellings)).toEqual([
			["-p", "-P", "--port", "--P", "--listen"],
			["-q", "-Q", "--q", "--Q", "--no-q", "--no-Q"],
			["-🔥", "-🚀", "--🔥", "--🚀", "--fire"],
		]);
	});

	it("lists .group() commands in code order, then the ungrouped ones", async () => {
		const leaf = (name: string) => defineCommand(name, (c) => c.action(() => {}));
		const model = await docs(
			new Crust("app")
				.add(leaf("misc"))
				.group("Core", (g) => g.add(leaf("deploy")).command("logs", (c) => c.action(() => {})))
				.group("Admin", (g) => g.add(leaf("users")))
				.group("Core", (g) => g.add(leaf("status"))),
		);
		expect(model.children.map(({ name, heading }) => [name, heading])).toEqual([
			["deploy", "Core"],
			["logs", "Core"],
			["status", "Core"],
			["users", "Admin"],
			["misc", undefined],
		]);
	});

	it("lists own and root-only Extension flags, then .group() flags in code order, then inherited flags", async () => {
		const region = defineContext("region")
			.flags({ region: { type: "string" } })
			.setup(({ flags }) => flags.region);
		const ext = defineExtension("test:ext").flags({
			trace: { type: "boolean" },
			about: { type: "boolean", recursive: false },
		});
		const model = await docs(
			new Crust("app")
				.extend(ext)
				.provide(region())
				.group("Resources", (g) =>
					g.flags({
						memory: { type: "string", valueName: "bytes" },
						mode: { type: "exclusive", flags: { fast: { type: "boolean" } } },
					}),
				)
				.flags({ verbose: { type: "boolean" } })
				.action(() => {}),
		);
		expect(
			model.flags.map(({ name, heading, inherited, valueName }) => [
				name,
				heading,
				inherited,
				valueName,
			]),
		).toEqual([
			["verbose", undefined, false, undefined],
			["about", undefined, false, undefined],
			["memory", "Resources", false, "bytes"],
			["fast", "Resources", false, undefined],
			["region", undefined, true, "string"],
			["trace", undefined, true, undefined],
		]);
	});

	it("documents examples and a schema's choices, default, and requiredness", async () => {
		const model = await docs(
			new Crust("app", { examples: ["app open", "app --state closed"] })
				.args({ name: "id", schema: z.string().regex(/^\d+$/) })
				.flags({
					state: { type: "string", schema: z.enum(["open", "closed"]).default("open") },
					labels: { type: "string", multiple: true, schema: z.array(z.enum(["bug", "docs"])) },
				})
				.action(() => {}),
		);
		expect(model.examples).toEqual(["app open", "app --state closed"]);
		expect(model.args[0]).toMatchObject({ token: "<id>", required: true });
		expect(model.flags[0]).toMatchObject({
			name: "state",
			required: false,
			choices: ["open", "closed"],
			default: "open",
		});
		expect(model.flags[1]).toMatchObject({
			name: "labels",
			required: true,
			choices: ["bug", "docs"],
		});
	});

	it("reads a list argument's schema choices from its items when it owns a key named negatable", async () => {
		const model = await docs(
			new Crust("app")
				.extend(defineExtension("owner").owns("negatable" as never))
				.args({
					name: "labels",
					variadic: true,
					schema: z.array(z.enum(["bug", "docs"])),
					...({ negatable: false } as object),
				})
				.action(() => {}),
		);
		expect(model.args[0]?.choices).toEqual(["bug", "docs"]);
	});

	it("keeps a declared default: null", async () => {
		const model = await docs(
			new Crust("app")
				.args({ name: "cfg", type: "json", default: null })
				.flags({ data: { type: "json", default: null } })
				.action(() => {}),
		);
		expect(model.args[0]?.default).toBeNull();
		expect(model.flags[0]?.default).toBeNull();
		expect(formatDescription({ default: model.flags[0]?.default })).toBe("[default: null]");
	});
});

describe("listedChildren", () => {
	/** A child whose every field but `meta` throws when read. */
	function metaOnly(name: string, hidden?: true): CommandSnapshot {
		const unread = (): never => {
			throw new Error(`read more than the meta of ${name}`);
		};
		return {
			meta: hidden ? { name, hidden } : { name },
			get hasAction() {
				return unread();
			},
			get args() {
				return unread();
			},
			get flags() {
				return unread();
			},
			get groups() {
				return unread();
			},
			get subCommands() {
				return unread();
			},
		};
	}

	it("lists by .group() heading in code order, then the ungrouped ones, reading only each child's meta", () => {
		const subCommands = {
			misc: metaOnly("misc"),
			deploy: metaOnly("deploy"),
			secret: metaOnly("secret", true),
			users: metaOnly("users"),
			status: metaOnly("status"),
		};
		const listed = listedChildren({
			meta: { name: "app" },
			hasAction: false,
			args: [],
			flags: {},
			groups: [
				{ title: "Core", commands: ["deploy"] },
				{ title: "Admin", commands: ["users"] },
				{ title: "Core", commands: ["status"] },
			],
			subCommands,
		});
		expect(listed.map(({ name, heading }) => [name, heading])).toEqual([
			["deploy", "Core"],
			["status", "Core"],
			["users", "Admin"],
			["misc", undefined],
		]);
		expect(listed[0]?.meta).toBe(subCommands.deploy.meta);
	});
});

describe("buildCommandDocumentation children", () => {
	it("documents no child, so builds none, until children is read, then returns the same array", async () => {
		const built: Array<string> = [];
		const lazy = (name: string) =>
			defineCommand(name, { description: name }, (cmd) => {
				built.push(name);
				return cmd.action(() => {});
			});
		// Children are built lazily when the app runs; `snapshot()` builds them all.
		const app = new Crust("app").add(lazy("build"), lazy("test")).action(({ rootCommand }) => {
			const model = buildCommandDocumentation(rootCommand);
			const before = { usage: model.usage, built: [...built] };
			const { children } = model;
			return {
				before,
				after: [...built],
				usages: children.map((child) => child.usage),
				same: model.children === children,
				frozen: Object.isFrozen(children),
				enumerable: Object.keys(model).includes("children"),
			};
		});

		expect(await app.run([])).toMatchObject({
			status: "completed",
			result: {
				before: { usage: "app", built: [] },
				after: ["build", "test"],
				usages: ["app build", "app test"],
				same: true,
				frozen: true,
				enumerable: true,
			},
		});
	});
});

describe("sharedInheritedFlags", () => {
	const verbose = defineExtension("verbose").flags({
		verbose: { type: "boolean", recursive: true },
	});
	const names = (flags: ReturnType<typeof sharedInheritedFlags>) => flags.map((flag) => flag.name);

	it("returns the flags every command inherits, and its own flags never", async () => {
		const root = await docs(
			new Crust("app")
				.extend(verbose)
				.command("build", (build) => build.flags({ watch: { type: "boolean" } }).action(() => {}))
				.command("test", (test) => test.flags({ watch: { type: "boolean" } }).action(() => {})),
		);

		expect(names(sharedInheritedFlags(root.children))).toEqual(["verbose"]);
	});

	it("shares nothing among fewer than two commands", async () => {
		const root = await docs(
			new Crust("app").extend(verbose).command("build", (build) => build.action(() => {})),
		);

		expect(sharedInheritedFlags([])).toEqual([]);
		expect(sharedInheritedFlags(root.children)).toEqual([]);
	});

	it("keeps apart a member of two exclusive groups that differ", async () => {
		const members = { "org-id": { type: "string" }, all: { type: "boolean" } } as const;
		const strict = defineCommand("strict", (command) =>
			command
				.provide(
					defineContext("strict")
						.flags({ scope: { type: "exclusive", required: true, flags: members } })
						.setup(() => 1)(),
				)
				.action(() => {}),
		);
		const loose = defineCommand("loose", (command) =>
			command
				.provide(
					defineContext("loose")
						.flags({ scope: { type: "exclusive", flags: members } })
						.setup(() => 1)(),
				)
				.action(() => {}),
		);
		const narrow = defineCommand("narrow", (command) =>
			command
				.provide(
					defineContext("narrow")
						.flags({
							scope: { type: "exclusive", required: true, flags: { "org-id": { type: "string" } } },
						})
						.setup(() => 1)(),
				)
				.action(() => {}),
		);
		const shared = async (app: AnyCrust) => names(sharedInheritedFlags((await docs(app)).children));

		// The same group under another name is one definition.
		expect(await shared(new Crust("app").add(strict, strict.as("again")))).toEqual([
			"org-id",
			"all",
		]);
		// One required and one optional; one with a member the other lacks.
		expect(await shared(new Crust("app").add(strict, loose))).toEqual([]);
		expect(await shared(new Crust("app").add(strict, narrow))).toEqual([]);
	});
});
