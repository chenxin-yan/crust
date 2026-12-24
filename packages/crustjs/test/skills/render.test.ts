import type { JsonObject } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";

import { confirmation, json, schema } from "../../src/extensions/index.ts";
import type { ArgDef, CommandSnapshot } from "../../src/index.ts";
import {
	snapshot as snapshotApp,
	defineCommand,
	defineContext,
	defineExtension,
} from "../../src/index.ts";
import { SKILLS } from "../../src/skills/id.ts";
import { renderSkill } from "../../src/skills/render.ts";
import type { RenderedFile, SkillMeta } from "../../src/skills/types.ts";
import { extraKeys } from "../support/helpers.ts";
import { makeCommand, snapshotFixture } from "../support/skills.ts";

const baseMeta: SkillMeta = {
	name: "test-cli",
	description: "A test CLI tool",
};

function findFile(files: Array<RenderedFile>, path: string): RenderedFile | undefined {
	return files.find((f) => f.path === path);
}

function expectTextContent(file: RenderedFile | undefined): string {
	if (typeof file?.content !== "string") {
		throw new Error(file ? `Expected text in ${file.path}` : "Expected a rendered file");
	}
	return file.content;
}

async function render(
	fixture: Parameters<typeof snapshotFixture>[0],
): Promise<Array<RenderedFile>> {
	return renderSkill(await snapshotFixture(fixture), baseMeta);
}

function buildSimpleSnapshot(): Promise<CommandSnapshot> {
	return snapshotFixture({ meta: baseMeta, run() {} });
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
	describe("SKILL.md content", () => {
		it("includes version in metadata when provided", async () => {
			const snapshot = await buildSimpleSnapshot();
			const meta: SkillMeta = { ...baseMeta, version: "1.2.3" };
			const files = renderSkill(snapshot, meta);
			const skill = findFile(files, "SKILL.md");

			expect(skill?.content).toContain('metadata:\n  version: "1.2.3"');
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

			expect(skill?.content).toContain("| `hybrid` | runnable, group |");
			expect(skill?.content).toContain("| `hybrid group` | group |");
			expect(skill?.content).toContain("| `hybrid group leaf` | runnable |");
		});
	});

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
				],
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
				],
				run() {},
			});
			const files = await render(cmd);
			expect(findFile(files, "commands/run.md")?.content).toContain(
				"| `-- extra...` | string | No | - |",
			);
		});

		it("omits arguments, flags and parent navigation for a bare root", async () => {
			const cmd = makeCommand({
				meta: { name: "serve" },
				run() {},
			});

			const files = await render(cmd);
			const serve = expectTextContent(findFile(files, "commands/serve.md"));

			expect(serve).not.toContain("## Arguments");
			expect(serve).not.toContain("## Flags");
			expect(serve).not.toContain("Parent:");
		});
	});

	describe("group command files", () => {
		it("links every command from SKILL.md and each subcommand from its group", async () => {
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
			const skill = expectTextContent(findFile(files, "SKILL.md"));
			const paths = [
				"commands/git.md",
				"commands/remote.md",
				"commands/remote/add.md",
				"commands/remote/remove.md",
			];
			expect(files.map((file) => file.path)).toEqual(["SKILL.md", ...paths]);
			for (const path of paths) {
				expect(skill).toContain(`[${path}](${path})`);
			}

			const remoteFile = expectTextContent(findFile(files, "commands/remote.md"));
			expect(remoteFile).toContain("## Subcommands");
			expect(remoteFile).toContain("- [`add`](remote/add.md) - Add a remote");
			expect(remoteFile).toContain("- [`remove`](remote/remove.md) - Remove a remote");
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
			const skill = expectTextContent(findFile(files, "SKILL.md"));
			expect(skill).not.toContain("## Usage");
			expect(skill).not.toContain("root command is directly executable");
			const parentFile = findFile(files, "commands/parent.md");

			expect(parentFile?.content).not.toContain("## Usage");
			expect(parentFile?.content).not.toContain("## Arguments");
			expect(parentFile?.content).not.toContain("## Flags");
			expect(parentFile?.content).toContain("## Subcommands");
		});
	});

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

			const rows = testContent
				.split("\n")
				.filter((line) => line.startsWith("| ") && line.includes("enable"));
			expect(rows).toEqual(["| `--mode` | string | No | Use enable \\| disable to toggle |"]);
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
	});

	describe("agent metadata", () => {
		it("documents the output JSON Schema of commands with .result()", async () => {
			const user = { type: "object", properties: { id: { type: "number" } }, required: ["id"] };
			const app = defineCommand("app")
				.add(
					defineCommand("user")
						.result(
							jsonSchemaOutput({
								$schema: "https://json-schema.org/draft/2020-12/schema",
								...user,
							}),
						)
						.action(() => ({ id: 1 })),
				)
				.add(defineCommand("list").action(() => {}));

			const files = renderSkill(await snapshotApp(app), baseMeta);

			expect(expectTextContent(findFile(files, "commands/user.md"))).toContain(
				'## Output\n\nThe command\'s result matches this JSON Schema:\n\n```json\n{"type":"object","properties":{"id":{"type":"number"}},"required":["id"]}\n```\n\n## Command Documentation Authority',
			);
			expect(expectTextContent(findFile(files, "commands/list.md"))).not.toContain("## Output");
		});
	});

	describe("flags every command inherits", () => {
		const app = defineCommand("app")
			.extend(json(), schema(), confirmation())
			.add(
				defineCommand("deploy")
					.use(confirmation)
					.action(() => {}),
				defineCommand("list")
					.flags({ all: { type: "boolean" } })
					.action(() => {}),
			);

		it("documents an inherited flag every runnable command accepts once, in SKILL.md", async () => {
			const files = renderSkill(await snapshotApp(app), baseMeta);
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
			const targets = defineCommand("app").add(
				defineCommand("a")
					.provide(text())
					.use(text)
					.action(() => {}),
				defineCommand("b")
					.provide(link())
					.use(link)
					.action(() => {}),
			);
			const files = renderSkill(await snapshotApp(targets), baseMeta);
			const row = "| `--target` | string | No | - |";

			expect(expectTextContent(findFile(files, "SKILL.md"))).not.toContain("## Global Flags");
			expect(expectTextContent(findFile(files, "commands/a.md"))).toContain(row);
			expect(expectTextContent(findFile(files, "commands/b.md"))).toContain(row);
		});
	});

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
			const root = await snapshotFixture({
				meta: { name: "My-CLI" },
				subCommands: { Sub: makeCommand({ meta: { name: "Sub" }, run() {} }) },
				run() {},
			});
			const files = renderSkill({ ...root, meta: { ...root.meta, name: "  My-CLI  " } }, baseMeta);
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
			const app = defineCommand("app")
				.args({ name: "x|y", type: "string" })
				.action(() => {});
			const files = renderSkill(await snapshotApp(app), baseMeta);
			const content = expectTextContent(findFile(files, "commands/app.md"));

			expect(content).toContain("| `x\\|y` | string | No | - |");
		});

		it("reads no env or deprecated annotation from an Extension's argument field", async () => {
			const owned = { env: { hint: "local" }, deprecated: "x" };
			// The types reject `env` and `deprecated` on an argument, so they are added after its type is fixed, as the keys an Extension owns.
			const arg = { name: "file", type: "string" as const, description: "The file" };
			Object.assign(arg, owned);
			const app = defineCommand("app")
				.extend(defineExtension("owner").owns(...extraKeys("env", "deprecated")))
				.args(arg)
				.action(() => {});
			const files = renderSkill(await snapshotApp(app), baseMeta);
			const content = expectTextContent(findFile(files, "commands/app.md"));

			expect(content).toContain("| `file` | string | No | The file |");
		});

		it("lists the command's aliases and its deprecation under its heading", async () => {
			const install = defineCommand("install", {
				description: "Install packages",
				aliases: ["i", "add"],
				deprecated: "Use `app get`.",
			}).action(() => {});
			const files = renderSkill(await snapshotApp(defineCommand("app").add(install)), baseMeta);
			const content = expectTextContent(findFile(files, "commands/install.md"));

			expect(content).toContain(
				"# `app install`\n\nInstall packages\n\nDeprecated: Use `app get`.\n\nAliases: `i`, `add`\n",
			);
		});

		it("writes a name holding backticks as a code span that keeps them", async () => {
			const tick = defineCommand("a`b", { description: "Tick", aliases: ["c``d"] })
				.args({ name: "x`y", type: "string" })
				.flags({ "f``g": { type: "string", default: "`" } })
				.action(() => {});
			const files = renderSkill(await snapshotApp(defineCommand("app").add(tick)), baseMeta);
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
