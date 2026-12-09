import type { ArgDef, CommandSnapshot } from "@crustjs/core";
import { Crust, defineCommand, defineContext, defineExtension } from "@crustjs/core";
import { confirmation, json, schema } from "@crustjs/extensions";
import type { JsonObject } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";

import { makeCommand, snapshotFixture } from "../tests/fixtures.ts";
import { SKILLS } from "./id.ts";
import { renderSkill } from "./render.ts";
import type { RenderedFile, SkillMeta } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Test helpers
// ────────────────────────────────────────────────────────────────────────────

const baseMeta: SkillMeta = {
	name: "test-cli",
	description: "A test CLI tool",
};

/**
 * Finds a rendered file by path from the result array.
 */
function findFile(files: Array<RenderedFile>, path: string): RenderedFile | undefined {
	return files.find((f) => f.path === path);
}

function hasTextContent(
	file: RenderedFile | undefined,
): file is RenderedFile & { content: string } {
	return typeof file?.content === "string";
}

function expectTextContent(file: RenderedFile | undefined): string {
	expect(file).toBeDefined();
	expect(hasTextContent(file)).toBe(true);
	if (!hasTextContent(file)) {
		throw new Error("Expected rendered text content");
	}
	return file.content;
}

async function render(
	fixture: Parameters<typeof snapshotFixture>[0],
): Promise<Array<RenderedFile>> {
	return renderSkill(await snapshotFixture(fixture), baseMeta);
}

/**
 * Builds a simple command snapshot from a makeCommand call for testing.
 */
async function buildSimpleSnapshot(): Promise<CommandSnapshot> {
	const cmd = makeCommand({
		meta: { name: "test-cli", description: "A test CLI tool" },
		run() {},
	});
	return await snapshotFixture(cmd);
}

/** Standard Schema whose output converts to `jsonSchema`. */
function jsonSchemaOutput(jsonSchema: JsonObject) {
	return {
		"~standard": {
			version: 1 as const,
			vendor: "test",
			validate: (value: unknown) => ({ value }),
			jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
		},
	};
}

describe("renderSkill", () => {
	// ────────────────────────────────────────────────────────────────────────
	// SKILL.md content
	// ────────────────────────────────────────────────────────────────────────

	describe("SKILL.md content", () => {
		it("includes version in metadata when provided", async () => {
			const snapshot = await buildSimpleSnapshot();
			const meta: SkillMeta = { ...baseMeta, version: "1.2.3" };
			const files = renderSkill(snapshot, meta);
			const skill = findFile(files, "SKILL.md");

			expect(skill?.content).toContain("metadata:");
			expect(skill?.content).toContain('  version: "1.2.3"');
		});

		it("omits the metadata block when no version is provided", async () => {
			const snapshot = await buildSimpleSnapshot();
			const files = renderSkill(snapshot, baseMeta);
			const skill = findFile(files, "SKILL.md");

			expect(skill?.content).not.toContain("metadata:");
			expect(skill?.content).not.toContain("version:");
		});

		it("includes usage section when root is runnable", async () => {
			const snapshot = await buildSimpleSnapshot();
			const files = renderSkill(snapshot, baseMeta);
			const skill = findFile(files, "SKILL.md");

			expect(skill?.content).toContain("## Usage");
			expect(skill?.content).toContain("root command is directly executable");
		});

		it("omits usage section when root is not runnable", async () => {
			const child = makeCommand({
				meta: { name: "child" },
				run() {},
			});
			const root = makeCommand({
				meta: { name: "app", description: "App" },
				subCommands: { child },
			});

			const files = await render(root);
			const skill = findFile(files, "SKILL.md");

			// Should not contain the runnable usage section
			expect(skill?.content).not.toContain("root command is directly executable");
		});

		it("escapes YAML-special characters in description", async () => {
			const snapshot = await buildSimpleSnapshot();
			const meta: SkillMeta = {
				...baseMeta,
				description: 'Deploy: the "app" to {production}',
			};
			const files = renderSkill(snapshot, meta);
			const skill = findFile(files, "SKILL.md");

			// Should be wrapped in double quotes with internal quotes escaped
			expect(skill?.content).toContain(
				String.raw`description: "Deploy: the \"app\" to {production}"`,
			);
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// SKILL.md command reference content
	// ────────────────────────────────────────────────────────────────────────

	describe("SKILL.md command reference content", () => {
		it("includes command descriptions in the markdown table", async () => {
			const child = makeCommand({
				meta: { name: "child" },
				run() {},
			});
			const root = makeCommand({
				meta: { name: "app", description: "Build | deploy" },
				subCommands: { child },
			});
			const files = await render(root);
			const skill = findFile(files, "SKILL.md");

			expect(skill).toBeDefined();
			expect(skill?.content).toContain("## Command Reference");
			expect(skill?.content).toContain("| Command | Type | Description | Documentation |");
			expect(skill?.content).toContain(
				"| `app` | group | Build \\| deploy | [commands/app.md](commands/app.md) |",
			);
			expect(skill?.content).toContain(
				"| `app child` | runnable | - | [commands/child.md](commands/child.md) |",
			);
		});

		it("shows correct type labels for runnable vs group", async () => {
			const leaf = makeCommand({
				meta: { name: "leaf" },
				run() {},
			});
			const group = makeCommand({
				meta: { name: "group" },
				subCommands: { leaf },
			});
			const hybrid = makeCommand({
				meta: { name: "hybrid" },
				subCommands: { group },
				run() {},
			});

			const files = await render(hybrid);
			const skill = findFile(files, "SKILL.md");

			// hybrid is both runnable and has children
			expect(skill?.content).toContain("| `hybrid` | runnable, group |");
			// group has children but is not runnable
			expect(skill?.content).toContain("| `hybrid group` | group |");
			// leaf is runnable with no children
			expect(skill?.content).toContain("| `hybrid group leaf` | runnable |");
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// Leaf command files
	// ────────────────────────────────────────────────────────────────────────

	describe("leaf command files", () => {
		it("renders an arguments table with required/optional/variadic", async () => {
			const cmd = makeCommand({
				meta: { name: "copy" },
				args: [
					{
						name: "source",
						type: "string",
						required: true,
						description: "Source path",
					},
					{
						name: "dest",
						type: "string",
						description: "Destination path",
					},
					{
						name: "extras",
						type: "string",
						variadic: true,
						description: "Extra files",
					},
				] as Array<ArgDef>,
				run() {},
			});

			const files = await render(cmd);
			const copy = findFile(files, "commands/copy.md");

			expect(copy?.content).toContain("## Arguments");
			expect(copy?.content).toContain("| `source` | string | Yes | Source path |");
			expect(copy?.content).toContain("| `dest` | string | No | Destination path |");
			expect(copy?.content).toContain("| `extras...` | string | No | Extra files |");
		});

		it('prefixes an "afterDoubleDash" argument with --', async () => {
			const cmd = makeCommand({
				meta: { name: "run" },
				args: [
					{ name: "task", type: "string", required: true },
					{ name: "extra", type: "string", variadic: "afterDoubleDash" },
				] as Array<ArgDef>,
				run() {},
			});
			const files = await render(cmd);
			expect(findFile(files, "commands/run.md")?.content).toContain(
				"| `-- extra...` | string | No | - |",
			);
		});

		it("omits arguments and flags sections when neither is defined", async () => {
			const cmd = makeCommand({
				meta: { name: "serve" },
				run() {},
			});

			const files = await render(cmd);
			const serve = findFile(files, "commands/serve.md");

			expect(serve?.content).not.toContain("## Arguments");
			expect(serve?.content).not.toContain("## Flags");
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// Group command files
	// ────────────────────────────────────────────────────────────────────────

	describe("group command files", () => {
		it("lists subcommands with links", async () => {
			const add = makeCommand({
				meta: { name: "add", description: "Add a remote" },
				run() {},
			});
			const remove = makeCommand({
				meta: { name: "remove", description: "Remove a remote" },
				run() {},
			});
			const remote = makeCommand({
				meta: { name: "remote", description: "Manage remotes" },
				subCommands: { add, remove },
			});
			const root = makeCommand({
				meta: { name: "git" },
				subCommands: { remote },
			});

			const files = await render(root);
			const remoteFile = findFile(files, "commands/remote.md");

			expect(remoteFile?.content).toContain("## Subcommands");
			expect(remoteFile?.content).toContain("[`add`]");
			expect(remoteFile?.content).toContain("[`remove`]");
			expect(remoteFile?.content).toContain("Add a remote");
			expect(remoteFile?.content).toContain("Remove a remote");
		});

		it("includes usage section when group is also runnable", async () => {
			const sub = makeCommand({
				meta: { name: "sub" },
				run() {},
			});
			const parent = makeCommand({
				meta: { name: "parent", description: "Parent command" },
				flags: {
					verbose: {
						type: "boolean",
						description: "Enable verbose output",
					},
				},
				subCommands: { sub },
				run() {},
			});

			const files = await render(parent);
			const parentFile = findFile(files, "commands/parent.md");

			expect(parentFile?.content).toContain("## Usage");
			expect(parentFile?.content).toContain("## Flags");
			expect(parentFile?.content).toContain("## Command Documentation Authority");
			expect(parentFile?.content).toContain("## Subcommands");
		});

		it("omits usage/args/flags sections when group is not runnable", async () => {
			const sub = makeCommand({
				meta: { name: "sub" },
				run() {},
			});
			const parent = makeCommand({
				meta: { name: "parent", description: "Parent command" },
				subCommands: { sub },
			});

			const files = await render(parent);
			const parentFile = findFile(files, "commands/parent.md");

			expect(parentFile?.content).not.toContain("## Usage");
			expect(parentFile?.content).not.toContain("## Arguments");
			expect(parentFile?.content).not.toContain("## Flags");
			expect(parentFile?.content).toContain("## Subcommands");
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// Link integrity
	// ────────────────────────────────────────────────────────────────────────

	describe("link integrity", () => {
		it("SKILL.md command reference lists all generated command files", async () => {
			const add = makeCommand({
				meta: { name: "add" },
				run() {},
			});
			const remote = makeCommand({
				meta: { name: "remote" },
				subCommands: { add },
			});
			const root = makeCommand({
				meta: { name: "git" },
				subCommands: { remote },
			});

			const files = await render(root);
			const skillContent = expectTextContent(findFile(files, "SKILL.md"));
			const commandFiles = files.filter((f) => f.path.startsWith("commands/")).map((f) => f.path);
			expect(commandFiles.toSorted()).toEqual([
				"commands/git.md",
				"commands/remote.md",
				"commands/remote/add.md",
			]);

			for (const cmdPath of commandFiles) {
				expect(skillContent).toContain(cmdPath);
			}
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// Edge cases
	// ────────────────────────────────────────────────────────────────────────

	describe("edge cases", () => {
		it("handles deeply nested commands (4 levels)", async () => {
			const deep = makeCommand({
				meta: { name: "deep", description: "Deep command" },
				run() {},
			});
			const level3 = makeCommand({
				meta: { name: "level3" },
				subCommands: { deep },
			});
			const level2 = makeCommand({
				meta: { name: "level2" },
				subCommands: { level3 },
			});
			const root = makeCommand({
				meta: { name: "root" },
				subCommands: { level2 },
			});

			const files = await render(root);

			const deepFile = findFile(files, "commands/level2/level3/deep.md");
			expect(deepFile).toBeDefined();
			expect(deepFile?.content).toContain("# `root level2 level3 deep`");
			expect(deepFile?.content).toContain("Parent: [`root level2 level3`](../level3.md)");
			expect(deepFile?.content).toContain("[Skill Overview](../../../SKILL.md)");
		});

		it("escapes pipe characters in description within table cells", async () => {
			const cmd = makeCommand({
				meta: { name: "test" },
				flags: {
					mode: {
						type: "string",
						description: "Use enable | disable to toggle",
					},
				},
				run() {},
			});

			const files = await render(cmd);
			const testContent = expectTextContent(findFile(files, "commands/test.md"));

			// Pipe should be escaped inside table cells
			expect(testContent).toContain(String.raw`Use enable \| disable to toggle`);
			// But the raw | should not appear unescaped in a table row
			const tableRows = testContent
				.split("\n")
				.filter((l) => l.startsWith("| ") && l.includes("enable"));
			for (const row of tableRows) {
				// Count unescaped pipes — they should only be column separators
				const cells = row.split(/(?<!\\)\|/).filter((c) => c.trim());
				expect(cells.length).toBe(4); // Flag, Type, Required, Description
			}
		});

		it.each(["\n", "\r\n", "\r"])("flattens %j line breaks within table cells", async (eol) => {
			const cmd = makeCommand({
				meta: { name: "test" },
				flags: {
					format: {
						type: "string",
						description: `Output format.${eol}One of json or text`,
					},
				},
				run() {},
			});

			const files = await render(cmd);
			const testContent = expectTextContent(findFile(files, "commands/test.md"));

			expect(testContent).toContain("| Output format. One of json or text |");
		});

		it("preserves pipe in command description outside tables", async () => {
			const cmd = makeCommand({
				meta: {
					name: "test",
					description: "Use `--flag` to enable | disable features",
				},
				run() {},
			});

			const files = await render(cmd);
			const test = findFile(files, "commands/test.md");

			// Outside tables, the raw description is preserved as-is
			expect(test?.content).toContain("Use `--flag` to enable | disable features");
		});

		it("root command file does not have parent navigation", async () => {
			const cmd = makeCommand({
				meta: { name: "app" },
				run() {},
			});

			const files = await render(cmd);
			const app = findFile(files, "commands/app.md");

			expect(app?.content).not.toContain("Parent:");
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// Agent metadata: output shapes
	// ────────────────────────────────────────────────────────────────────────

	describe("agent metadata", () => {
		it("documents the output JSON Schema of commands with .output()", async () => {
			const user = { type: "object", properties: { id: { type: "number" } }, required: ["id"] };
			const app = new Crust("app")
				.command("user", (c) =>
					c
						.output(
							jsonSchemaOutput({
								$schema: "https://json-schema.org/draft/2020-12/schema",
								...user,
							}),
						)
						.action(() => ({ id: 1 })),
				)
				.command("list", (c) => c.action(() => {}));

			const files = renderSkill(await app.snapshot(), baseMeta);

			expect(expectTextContent(findFile(files, "commands/user.md"))).toContain(
				'## Output\n\nThe command\'s result matches this JSON Schema:\n\n```json\n{"type":"object","properties":{"id":{"type":"number"}},"required":["id"]}\n```\n\n## Command Documentation Authority',
			);
			expect(expectTextContent(findFile(files, "commands/list.md"))).not.toContain("## Output");
		});
	});

	describe("flags every command inherits", () => {
		const app = new Crust("app").extend(json(), schema(), confirmation()).add(
			defineCommand("deploy", (c) => c.use(confirmation).action(() => {})),
			defineCommand("list", (c) => c.flags({ all: { type: "boolean" } }).action(() => {})),
		);

		it("documents an inherited flag every runnable command accepts once, in SKILL.md", async () => {
			const files = renderSkill(await app.snapshot(), baseMeta);
			const skill = expectTextContent(findFile(files, "SKILL.md"));
			const list = expectTextContent(findFile(files, "commands/list.md"));
			const deploy = expectTextContent(findFile(files, "commands/deploy.md"));

			expect(skill).toContain(
				"## Global Flags\n\nEvery runnable command above also accepts these flags.\n\n| Flag | Type | Required | Description |\n| ---- | ---- | -------- | ----------- |\n| `--json` | boolean | No | Print machine-readable JSON output |\n",
			);
			expect(list).not.toContain("`--json`");
			expect(list).toContain("| `--all` | boolean | No | - |");
			expect(list).toContain("The [Global Flags](../SKILL.md#global-flags) apply too.");
			expect(list).toContain("documented in this file and in the Global Flags as supported");
			// Only deploy uses confirmation, so its --yes stays in its own table.
			expect(deploy).toContain("| `-y`, `--yes` | boolean | No | Confirm without asking |");
			expect(skill).not.toContain("`--yes`");
		});

		it("keeps a flag in each command's file when they define it differently and print it alike", async () => {
			// A `url` flag is documented as a string, and rejects what a plain string flag takes.
			const text = defineContext("text")
				.flags({ target: { type: "string" } })
				.setup(() => {});
			const link = defineContext("link")
				.flags({ target: { type: "url" } })
				.setup(() => {});
			const targets = new Crust("app").add(
				defineCommand("a", (c) => c.provide(text()).action(() => {})),
				defineCommand("b", (c) => c.provide(link()).action(() => {})),
			);
			const files = renderSkill(await targets.snapshot(), baseMeta);
			const row = "| `--target` | string | No | - |";

			expect(expectTextContent(findFile(files, "SKILL.md"))).not.toContain("## Global Flags");
			expect(expectTextContent(findFile(files, "commands/a.md"))).toContain(row);
			expect(expectTextContent(findFile(files, "commands/b.md"))).toContain(row);
		});
	});

	// ────────────────────────────────────────────────────────────────────────
	// Skills-specific projection of Core command documentation
	// ────────────────────────────────────────────────────────────────────────

	describe("command documentation projection", () => {
		it("rejects a direct subcommand that would overwrite the root command file", async () => {
			const child = makeCommand({ meta: { name: "demo" }, run: () => {} });
			const root = makeCommand({ meta: { name: "demo" }, subCommands: { demo: child } });

			await expect(render(root)).rejects.toThrow(
				'Cannot generate skills: commands "demo" and "demo demo" both render to "commands/demo.md".',
			);
		});

		it("omits hidden commands, including a hidden child named like the root", async () => {
			const root = makeCommand({
				meta: { name: "demo" },
				subCommands: {
					demo: makeCommand({ meta: { name: "demo", hidden: true }, run() {} }),
					visible: makeCommand({ meta: { name: "visible" }, run() {} }),
					secret: makeCommand({ meta: { name: "secret", hidden: true }, run() {} }),
				},
			});

			const files = await render(root);

			expect(files.map((file) => file.path)).toEqual([
				"SKILL.md",
				"commands/demo.md",
				"commands/visible.md",
			]);
			expect(expectTextContent(findFile(files, "commands/demo.md"))).toContain(
				"- [`visible`](visible.md)\n\n",
			);
		});

		it("trims and lowercases command names in files, invocations, and links", async () => {
			const root = makeCommand({
				meta: { name: "  My-CLI  " },
				subCommands: { Sub: makeCommand({ meta: { name: "Sub" }, run() {} }) },
				run() {},
			});

			const files = await render(root);
			const skill = expectTextContent(findFile(files, "SKILL.md"));

			expect(files.map((file) => file.path)).toEqual([
				"SKILL.md",
				"commands/my-cli.md",
				"commands/sub.md",
			]);
			expect(skill).toContain(
				"| `my-cli sub` | runnable | - | [commands/sub.md](commands/sub.md) |",
			);
			expect(skill).toContain("You should see [my-cli](commands/my-cli.md) for usage details.");
			expect(expectTextContent(findFile(files, "commands/my-cli.md"))).toContain(
				"- [`sub`](sub.md)",
			);
		});

		it("renders custom usage verbatim and generated usage otherwise", async () => {
			const root = makeCommand({
				meta: { name: "app" },
				subCommands: {
					build: makeCommand({
						meta: { name: "build", usage: "build [options] <entry>" },
						run() {},
					}),
				},
				run() {},
			});

			const files = await render(root);

			expect(findFile(files, "commands/build.md")?.content).toContain(
				"```\nbuild [options] <entry>\n```",
			);
			expect(findFile(files, "commands/app.md")?.content).toContain("```\napp\n```");
		});

		it("renders only sections whose audience includes skills", async () => {
			const other = "acme:other";
			const cmd = makeCommand({
				meta: {
					name: "deploy",
					sections: [
						{ title: "Skills only", body: "visible", only: [SKILLS] },
						{ title: "Other only", body: "hidden", only: [other] },
						{ title: "Not skills", body: "hidden", except: [SKILLS] },
						{ title: "Everyone", body: "shared" },
					],
				},
				run() {},
			});

			const deploy = expectTextContent(findFile(await render(cmd), "commands/deploy.md"));

			expect(deploy).toContain("## Skills only\nvisible\n\n## Everyone\nshared\n\n## Usage");
			expect(deploy).not.toContain("hidden");
		});

		it("fences a literal section's body, longer than any run of backticks in it", async () => {
			const cmd = makeCommand({
				meta: {
					name: "deploy",
					sections: [
						{
							title: "Setup",
							literal: true,
							body: "# bash, in ~/.bashrc\nsource <(deploy completion bash)\necho ```",
						},
					],
				},
				run() {},
			});

			const deploy = expectTextContent(findFile(await render(cmd), "commands/deploy.md"));

			expect(deploy).toContain(
				"## Setup\n````\n# bash, in ~/.bashrc\nsource <(deploy completion bash)\necho ```\n````\n\n",
			);
		});

		it("sorts subcommands and flags alphabetically", async () => {
			const group = makeCommand({
				meta: { name: "group" },
				subCommands: {
					zeta: makeCommand({ meta: { name: "zeta" }, run() {} }),
					alpha: makeCommand({ meta: { name: "alpha" }, run() {} }),
					beta: makeCommand({ meta: { name: "beta" }, run() {} }),
				},
				flags: { zulu: { type: "boolean" }, able: { type: "string" } },
				run() {},
			});

			const files = await render(makeCommand({ meta: { name: "app" }, subCommands: { group } }));
			const content = expectTextContent(findFile(files, "commands/group.md"));

			expect(files.map((file) => file.path).slice(3)).toEqual([
				"commands/group/alpha.md",
				"commands/group/beta.md",
				"commands/group/zeta.md",
			]);
			expect(content).toContain("| `--able` | string | No | - |\n| `--zulu` | boolean | No | - |");
			expect(content).toContain(
				"- [`alpha`](group/alpha.md)\n- [`beta`](group/beta.md)\n- [`zeta`](group/zeta.md)",
			);
		});

		it("annotates env, defaults, and choices like Core help", async () => {
			const cmd = makeCommand({
				meta: { name: "serve" },
				args: [{ name: "mode", type: "string", choices: ["dev", "prod"], default: "dev" }],
				flags: {
					format: {
						type: "string",
						description: "Output format",
						choices: ["json", "text"],
						env: "SERVE_FORMAT",
					},
				},
				run() {},
			});

			const serve = expectTextContent(findFile(await render(cmd), "commands/serve.md"));

			expect(serve).toContain(
				'| `mode` | string | No | `[default: "dev"]` `[choices: dev, prod]` |',
			);
			expect(serve).toContain(
				"| `--format` | string | No | Output format `[env: SERVE_FORMAT]` `[choices: json, text]` |",
			);
		});

		it("escapes a | in an argument name, which would end its table cell", async () => {
			const app = new Crust("app").args({ name: "x|y", type: "string" }).action(() => {});
			const files = renderSkill(await app.snapshot(), baseMeta);
			const content = expectTextContent(findFile(files, "commands/app.md"));

			expect(content).toContain("| `x\\|y` | string | No | - |");
		});

		it("reads no env or deprecated annotation from an Extension's argument field", async () => {
			const owned = { env: { hint: "local" }, deprecated: "x" };
			// The types reject `env` and `deprecated` on an argument, so they are added after its type is fixed, as the keys an Extension owns.
			const arg = { name: "file", type: "string" as const, description: "The file" };
			Object.assign(arg, owned);
			const app = new Crust("app")
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `.owns()` takes only the field names this Extension's types declare; the two here are declared only at runtime.
				.extend(defineExtension("owner").owns("env" as never, "deprecated" as never))
				.args(arg)
				.action(() => {});
			const files = renderSkill(await app.snapshot(), baseMeta);
			const content = expectTextContent(findFile(files, "commands/app.md"));

			expect(content).toContain("| `file` | string | No | The file |");
		});

		it("lists the command's aliases and its deprecation under its heading", async () => {
			const install = defineCommand(
				"install",
				{ description: "Install packages", aliases: ["i", "add"], deprecated: "Use `app get`." },
				(command) => command.action(() => {}),
			);
			const files = renderSkill(await new Crust("app").add(install).snapshot(), baseMeta);
			const content = expectTextContent(findFile(files, "commands/install.md"));

			expect(content).toContain(
				"# `app install`\n\nInstall packages\n\nDeprecated: Use `app get`.\n\nAliases: `i`, `add`\n",
			);
		});

		it("writes a name holding backticks as a code span that keeps them", async () => {
			const tick = defineCommand("a`b", { description: "Tick", aliases: ["c``d"] }, (command) =>
				command
					.args({ name: "x`y", type: "string" })
					.flags({ "f``g": { type: "string", default: "`" } })
					.action(() => {}),
			);
			const files = renderSkill(await new Crust("app").add(tick).snapshot(), baseMeta);
			const content = expectTextContent(findFile(files, "commands/a`b.md"));

			expect(content).toContain("# ``app a`b``\n\nTick\n\nAliases: ```c``d```\n");
			expect(content).toContain("| ``x`y`` | string | No | - |");
			expect(content).toContain('| ```--f``g``` | string | No | ``[default: "`"]`` |');
			expect(content).toContain("Parent: [`app`](app.md)");
			expect(expectTextContent(findFile(files, "commands/app.md"))).toContain(
				"- [``a`b``](a`b.md) - Tick",
			);
			expect(expectTextContent(findFile(files, "SKILL.md"))).toContain(
				"| ``app a`b`` | runnable | Tick |",
			);
		});

		it("marks deprecated flags and leaves hidden flags out", async () => {
			const cmd = makeCommand({
				meta: { name: "serve" },
				flags: {
					old: { type: "string", description: "Old", deprecated: "Use --new." },
					secret: { type: "boolean", hidden: true },
				},
				run() {},
			});

			const serve = expectTextContent(findFile(await render(cmd), "commands/serve.md"));

			expect(serve).toContain("| `--old` | string | No | Old `[deprecated: Use --new.]` |");
			expect(serve).not.toContain("secret");
		});

		it("formats defaults like Core help and displays other value types as strings", async () => {
			const schemaArg = {
				name: "target",
				schema: {
					"~standard": { version: 1, vendor: "test", validate: (value: unknown) => ({ value }) },
				},
			} as ArgDef;
			const cmd = makeCommand({
				meta: { name: "serve" },
				args: [schemaArg],
				flags: {
					port: { type: "number", default: 8080 },
					host: { type: "string", default: "localhost" },
					watch: { type: "boolean", default: true },
					entry: { type: "string", multiple: true, default: ["src/index.ts", "src/cli.ts"] },
					root: { type: "path" },
					workers: { type: "integer" },
					verbose: { type: "count" },
				},
				run() {},
			});

			const serve = expectTextContent(findFile(await render(cmd), "commands/serve.md"));

			expect(serve).toContain("| `target` | string | No | - |");
			expect(serve).toContain(
				"| `--entry` | string | No | Can be specified multiple times `[default: src/index.ts, src/cli.ts]` |",
			);
			expect(serve).toContain('| `--host` | string | No | `[default: "localhost"]` |');
			expect(serve).toContain("| `--port` | number | No | `[default: 8080]` |");
			expect(serve).toContain("| `--root` | string | No | - |");
			expect(serve).toContain("| `--workers` | integer | No | - |");
			expect(serve).toContain("| `--verbose` | count | No | Can be specified multiple times |");
			expect(serve).toContain("| `--watch`, `--no-watch` | boolean | No | `[default: true]` |");
		});

		it("lists examples after the usage and a declared value name with the flag", async () => {
			const cmd = makeCommand({
				meta: { name: "serve", examples: ["test-cli serve -m 1G"] },
				flags: {
					memory: { type: "string", short: "m", valueName: "bytes" },
					out: { type: "string", valueName: "file|directory" },
				},
				run() {},
			});

			const serve = expectTextContent(findFile(await render(cmd), "commands/serve.md"));

			expect(serve).toContain(
				"```\nserve [options]\n```\n\n## Examples\n\n```\ntest-cli serve -m 1G\n```",
			);
			expect(serve).toContain("| `-m`, `--memory <bytes>` | string | No | - |");
			expect(serve).toContain("| `--out <file\\|directory>` | string | No | - |");
		});
	});
});
