import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import type { StandardJSONSchema } from "@crustjs/utils/schema";
import { describe, expect, it } from "vite-plus/test";

import {
	snapshot,
	run,
	Crust,
	CrustError,
	defineCommand,
	defineContext,
	defineExtension,
} from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import { confirmation } from "./confirmation.ts";
import { help } from "./help.ts";
import { jsonInput } from "./json-input.ts";
import { json } from "./json.ts";
import { renderCommandIndex, schema } from "./schema.ts";

const deployResult = {
	type: "object",
	properties: { id: { type: "string" } },
	required: ["id"],
};

/** A declared output whose `jsonSchema.output` returns `output`, or throws when `output` is an Error. */
function outputSchema(output: JsonObject | Error): StandardJSONSchema<{ id: string }> {
	return {
		"~standard": {
			version: 1,
			vendor: "test",
			jsonSchema: {
				input: () => ({}),
				output: () => {
					if (output instanceof Error) {
						throw output;
					}
					return output;
				},
			},
		},
	};
}

function buildCli() {
	return new Crust("mycli", { description: "Test CLI" })
		.extend(schema(), help())
		.add(
			defineCommand(
				"deploy",
				{ description: "Deploy the app", examples: ["mycli deploy staging -f"] },
				(cmd) =>
					cmd
						.args({
							name: "target",
							type: "string",
							required: true,
							description: "Where to deploy",
							choices: ["staging", "production"],
						})
						.flags({
							force: { type: "boolean", short: "f", description: "Skip checks", default: false },
							tag: { type: "string", multiple: true, env: "DEPLOY_TAG", valueName: "name" },
						})
						.result(outputSchema(deployResult))
						.action(() => ({ id: "dep_1" })),
			),
			defineCommand("remote", { description: "Manage remotes" }, (cmd) =>
				cmd.add(
					defineCommand("add", { aliases: ["new"] }, (sub) =>
						sub
							.args({ name: "url", type: "url", required: true })
							.result(outputSchema(new Error("cannot convert")))
							.action(() => ({ id: "r" })),
					),
				),
			),
			defineCommand("internal", { hidden: true }, (cmd) => cmd.action(() => {})),
		)
		.action(() => {});
}

describe("schema", () => {
	it("prints its JSON once under --json, on stdout", async () => {
		const app = buildCli().extend(json());
		const plain = await captureExecute(app, ["schema", "deploy"]);
		const { stdout, stderr, exitCode } = await captureExecute(app, ["schema", "deploy", "--json"]);

		expect({ stdout, stderr, exitCode }).toEqual({ stdout: plain.stdout, stderr: "", exitCode: 0 });
	});

	it("prints a command's input and output JSON Schema", async () => {
		const { stdout, stderr, exitCode } = await captureExecute(buildCli(), ["schema", "deploy"]);

		expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
		expect(JSON.parse(stdout)).toEqual({
			input: {
				type: "object",
				properties: {
					target: {
						type: "string",
						enum: ["staging", "production"],
						description: "Where to deploy",
					},
					force: { type: "boolean", description: "Skip checks", default: false },
					tag: {
						type: "array",
						items: { type: "string" },
						description: "Falls back to $DEPLOY_TAG",
					},
				},
				required: ["target"],
			},
			output: deployResult,
		});
	});

	it("omits output when the schema cannot produce JSON Schema, and resolves aliases", async () => {
		const { stdout } = await captureExecute(buildCli(), ["schema", "remote", "new"]);

		expect(JSON.parse(stdout)).toEqual({
			input: {
				type: "object",
				properties: {
					url: { type: "string", format: "uri" },
				},
				required: ["url"],
			},
		});
	});

	it("describes the root command without a path", async () => {
		const { stdout } = await captureExecute(buildCli(), ["schema"]);

		const described = parseJsonText(stdout);
		if (
			!isJsonObject(described) ||
			!isJsonObject(described.input) ||
			!isJsonObject(described.input.properties)
		) {
			throw new Error(`Expected an input schema with properties: ${stdout}`);
		}
		expect(Object.keys(described)).toEqual(["input"]);
		// Extension flags such as --help and --llms are no command input.
		expect(Object.keys(described.input.properties)).toEqual([]);
	});

	it("returns the schema as the run() result", async () => {
		const outcome = await run(buildCli(), ["schema"], { args: { path: ["remote", "add"] } });

		expect(outcome.status).toBe("completed");
		expect(outcome.status === "completed" && outcome.result).toMatchObject({
			input: { required: ["url"] },
		});
	});

	it("fails with COMMAND_NOT_FOUND naming an unknown path", async () => {
		const outcome = await run(buildCli(), ["schema"], { args: { path: ["remote", "ad", "x"] } });

		expect(outcome.status).toBe("failed");
		const error = outcome.status === "failed" ? outcome.error : undefined;
		expect(error).toBeInstanceOf(CrustError);
		expect(error).toMatchObject({
			code: "COMMAND_NOT_FOUND",
			message: 'Unknown command "remote ad".',
			details: { input: "ad", available: ["add"], commandPath: ["mycli", "remote"] },
		});
		// The parent snapshot is read by renderers and left out of the error's JSON, as on Core's.
		expect(JSON.stringify(error)).not.toContain("subCommands");
		expect(await captureExecute(buildCli(), ["schema", "nope"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown command "nope".\n',
			exitCode: 2,
		});
	});

	it("--llms prints a Markdown index of every visible command", async () => {
		const { stdout, stderr, exitCode } = await captureExecute(buildCli(), ["--llms"]);

		expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
		expect(stdout).toBe(
			[
				"# mycli",
				"",
				"Global flags, accepted by every command below:",
				"",
				"- `-h`, `--help` (boolean): Show help",
				"",
				"## `mycli [options]`",
				"",
				"Test CLI",
				"",
				"Flags:",
				"",
				"- `--llms` (boolean): Print a Markdown index of all commands for LLMs",
				"",
				"## `mycli deploy <target> [options]`",
				"",
				"Deploy the app",
				"",
				"Examples:",
				"",
				"```",
				"mycli deploy staging -f",
				"```",
				"",
				"Arguments:",
				"",
				"- `<target>` (string): Where to deploy [choices: staging, production]",
				"",
				"Flags:",
				"",
				"- `-f`, `--force` (boolean): Skip checks [default: false]",
				"- `--tag <name>` (string, multiple): [env: DEPLOY_TAG]",
				"",
				"## `mycli remote <command> [options]`",
				"",
				"Manage remotes",
				"",
				"## `mycli remote add <url> [options]`",
				"",
				"Arguments:",
				"",
				"- `<url>` (url)",
				"",
				"## `mycli schema [path...] [options]`",
				"",
				"Print a command's input and output JSON Schema",
				"",
				"Arguments:",
				"",
				"- `[path...]` (string): Command path, e.g. `remote add`; omit for the root command",
				"",
			].join("\n"),
		);
	});

	it("--llms labels a count flag as given more than once, as a multiple one", async () => {
		const app = new Crust("tool").flags({
			verbose: { type: "count", short: "v" },
			tag: { type: "string", multiple: true },
		});

		const index = await renderCommandIndex(await snapshot(app));

		expect(index).toContain("- `-v`, `--verbose` (count, multiple)\n- `--tag` (string, multiple)");
	});

	it("--llms reads no env or deprecated annotation from an Extension's argument field", async () => {
		const owned = { env: { hint: "local" }, deprecated: "x" };
		// The types reject `env` and `deprecated` on an argument, so they are added after its type is fixed, as the keys an Extension owns.
		const arg = { name: "file", type: "string" as const, description: "The file" };
		Object.assign(arg, owned);
		const app = new Crust("tool")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `env` and `deprecated` are keys no package adds to arguments; owning them lets the argument below carry them
			.extend(defineExtension("owner").owns("env" as never, "deprecated" as never))
			.args(arg);

		const index = await renderCommandIndex(await snapshot(app));

		expect(index).toMatch(/- `\[file\]` \(string\): The file$/m);
	});

	it("--llms writes a name holding backticks as a code span that keeps them", async () => {
		const app = new Crust("tool").add(
			defineCommand("a`b", (cmd) =>
				cmd
					.args({ name: "x`y", type: "string" })
					.flags({ "f``g": { type: "string" } })
					.action(() => {}),
			),
		);

		const index = await renderCommandIndex(await snapshot(app));

		expect(index).toContain(
			"## ``tool a`b [x`y] [options]``\n\nArguments:\n\n- ``[x`y]`` (string)\n\nFlags:\n\n- ```--f``g``` (string)",
		);
	});

	it("--llms lists an inherited flag under each command that accepts it when not every command does", async () => {
		const app = new Crust("tool").extend(schema(), confirmation()).add(
			defineCommand("drop", (cmd) => cmd.use(confirmation).action(() => {})),
			defineCommand("list", (cmd) => cmd.action(() => {})),
		);

		const { stdout } = await captureExecute(app, ["--llms"]);

		expect(stdout).not.toContain("accepted by every command");
		expect(stdout).toContain(
			"## `tool drop [options]`\n\nGlobal flags:\n\n- `-y`, `--yes` (boolean): Confirm without asking\n",
		);
		expect(stdout).toContain("## `tool list`\n\n## `tool schema");
	});

	it("--llms keeps a flag under its commands when they define it differently and print it alike", async () => {
		// One name, two Contexts: `--tags a,b` is two values for the root and one for the child.
		const comma = defineContext("comma")
			.flags({ tags: { type: "string", multiple: true, delimiter: "," } })
			.setup(() => {});
		const pipe = defineContext("pipe")
			.flags({ tags: { type: "string", multiple: true, delimiter: "|" } })
			.setup(() => {});
		const app = new Crust("tool")
			.provide(comma())
			.add(defineCommand("child", (cmd) => cmd.provide(pipe()).action(() => {})));

		const index = await renderCommandIndex(await snapshot(app));

		expect(index).not.toContain("accepted by every command");
		expect(index.match(/Global flags:\n\n- `--tags` \(string, multiple\)/g)).toHaveLength(2);
	});

	it("--llms renders each listed command's sections visible to schema() after its flags", async () => {
		const schemaExtension = schema();
		const cli = new Crust("mycli", {
			sections: [
				{ title: "Auth", body: "Set MYCLI_TOKEN." },
				{ title: "Not for schema", body: "Help only.", except: [schemaExtension] },
			],
		})
			.extend(schemaExtension, json(), jsonInput())
			.add(
				defineCommand(
					"deploy",
					{ sections: [{ title: "Safety", body: "Run preview first." }] },
					(cmd) => cmd.action(() => {}),
				),
				defineCommand(
					"internal",
					{ hidden: true, sections: [{ title: "Secret", body: "Hidden body." }] },
					(cmd) => cmd.action(() => {}),
				),
			)
			.action(() => {});

		const { stdout } = await captureExecute(cli, ["--llms"]);
		const [root, deploy] = stdout.split("\n## ").slice(1);

		expect(root).toMatch(
			/- `--llms` [^\n]*\n\n### Auth\n\nSet MYCLI_TOKEN\.\n\n### JSON output\n\n--json [^\n]*\n\n### JSON input\n\n--input [^\n]*\n$/,
		);
		expect(deploy).toMatch(/\n\n### Safety\n\nRun preview first\.\n$/);
		expect(stdout).not.toContain("Not for schema");
		expect(stdout).not.toContain("Secret");
	});

	it("--llms fences a literal section's body, as completion's Setup is", async () => {
		const cli = new Crust("mycli", {
			sections: [
				{
					title: "Setup",
					literal: true,
					body: "# bash, in ~/.bashrc\nsource <(mycli completion bash)",
				},
			],
		})
			.extend(schema())
			.action(() => {});

		const { stdout } = await captureExecute(cli, ["--llms"]);

		expect(stdout).toContain(
			"### Setup\n\n```\n# bash, in ~/.bashrc\nsource <(mycli completion bash)\n```\n",
		);
	});

	it('--llms places an "afterDoubleDash" argument after --', async () => {
		const app = new Crust("mono")
			.extend(schema())
			.add(
				defineCommand("run", (cmd) =>
					cmd
						.args(
							{ name: "task", type: "string", required: true },
							{ name: "extra", type: "string", variadic: "afterDoubleDash" },
						)
						.action(() => {}),
				),
			);
		const { stdout } = await captureExecute(app, ["--llms"]);
		expect(stdout).toContain("## `mono run <task> [-- <extra>...]`");
		expect(stdout).toContain("- `[-- <extra>...]` (string)");
	});

	it("renderCommandIndex() renders what --llms prints without running the app", async () => {
		const app = buildCli();
		const { stdout } = await captureExecute(app, ["--llms"]);

		expect(`${await renderCommandIndex(await snapshot(app))}\n`).toBe(stdout);
	});

	it("takes another command name, leaving the app's own schema command alone", async () => {
		const app = new Crust("mycli")
			.extend(schema({ commandName: "describe" }))
			.add(defineCommand("schema", (cmd) => cmd.action(({ stdout }) => stdout("own"))));

		expect((await captureExecute(app, ["schema"])).stdout).toBe("own\n");
		const described = await run(app, ["describe"], { args: { path: ["schema"] } });
		expect(described).toMatchObject({ status: "completed", result: { input: { type: "object" } } });
	});

	it("--llms is root-only", async () => {
		const { exitCode, stderr } = await captureExecute(buildCli(), ["deploy", "staging", "--llms"]);

		expect(exitCode).toBe(2);
		expect(stderr).toContain("--llms");
	});
});
