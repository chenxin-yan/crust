import { describe, expect, it, vi } from "vite-plus/test";

import { snapshot, Crust, defineCommand, unknownCommand } from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import { didYouMean } from "./did-you-mean.ts";
import { jsonInput } from "./json-input.ts";
import { json } from "./json.ts";

describe("didYouMean", () => {
	it("adds the suggestion to Core's error line and prints nothing itself", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("deploy", (cmd) => cmd.action(() => {})));

		expect(await captureExecute(app, ["delpoy"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown command "delpoy". Did you mean "deploy"?\n',
			exitCode: 2,
		});
	});

	it("reports the unknown command even when a sibling recipe throws", async () => {
		const built: Array<string> = [];
		const app = new Crust("app").extend(didYouMean()).add(
			defineCommand("build", (cmd) => {
				built.push("build");
				return cmd.action(() => {});
			}),
			defineCommand("broken", () => {
				built.push("broken");
				throw new Error("broken recipe");
			}),
		);

		const { stderr, exitCode } = await captureExecute(app, ["buld"]);

		expect(stderr).toContain('Unknown command "buld"');
		expect(stderr).toContain('Did you mean "build"?');
		expect(stderr).not.toContain("broken recipe");
		expect(exitCode).toBe(2);
		expect(built).toEqual([]);
	});

	it("suggests a subcommand for a word a root action declines with unknownCommand()", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("build", (cmd) => cmd.action(() => {})))
			.args({ name: "script", type: "string", required: true })
			.action(({ args, command }) => {
				throw unknownCommand(command, args.script);
			});

		const { stderr, exitCode } = await captureExecute(app, ["buidl"]);

		expect(stderr).toContain('Unknown command "buidl". Did you mean "build"?');
		expect(exitCode).toBe(2);
	});

	it("breaks tied scores by canonical name", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("zebra", { aliases: ["cap"] }, (cmd) => cmd.action(() => {})))
			.add(defineCommand("cat", (cmd) => cmd.action(() => {})));

		// localeCompare loads ICU collation, about 67 M instructions on Node.
		const localeCompare = vi.spyOn(String.prototype, "localeCompare");
		const { stderr } = await captureExecute(app, ["car"]);
		const localeCompareCalls = localeCompare.mock.calls.length;
		localeCompare.mockRestore();

		expect(stderr).toContain('Did you mean "cat"?');
		expect(localeCompareCalls).toBe(0);
	});

	it("suggests the canonical name when the input matches an alias", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("issue", { aliases: ["i", "issues"] }, (cmd) => cmd.action(() => {})));

		// Two edits from the alias, three from the canonical name.
		const { stderr, exitCode } = await captureExecute(app, ["issuesss"]);

		expect(stderr).toBe('Error: Unknown command "issuesss". Did you mean "issue"?\n');
		expect(exitCode).toBe(2);
	});

	it("prefers the closer canonical over a short colliding alias", async () => {
		// Regression: the typo "insall" must suggest "install" (Lev 1), not
		// "issue" via its 1-char alias "i". A short alias must not win simply
		// because it is a prefix of the input.
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("issue", { aliases: ["i"] }, (cmd) => cmd.action(() => {})))
			.add(defineCommand("install", (cmd) => cmd.action(() => {})));

		const { stderr } = await captureExecute(app, ["insall"]);

		expect(stderr).toContain('Did you mean "install"?');
		expect(stderr).not.toContain('Did you mean "issue"?');
	});

	it("never suggests a `meta.hidden: true` command, even on a close match", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("build", (cmd) => cmd.action(() => {})))
			.add(defineCommand("__complete", { hidden: true }, (cmd) => cmd.action(() => {})));

		const { stderr } = await captureExecute(app, ["__complet"]);

		expect(stderr).toContain('Unknown command "__complet"');
		expect(stderr).not.toContain("__complete");
	});

	it("suggests prefixes and names within two edits", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("add", (cmd) => cmd.action(() => {})))
			.add(defineCommand("install", (cmd) => cmd.action(() => {})));

		expect((await captureExecute(app, ["ins"])).stderr).toContain('Did you mean "install"?');
		expect((await captureExecute(app, ["adz"])).stderr).toContain('Did you mean "add"?');
		expect((await captureExecute(app, ["zzz"])).stderr).toBe('Error: Unknown command "zzz".\n');
	});

	it("never suggests a command for an empty word", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("add", (cmd) => cmd.action(() => {})))
			.args({ name: "script", type: "string", required: true })
			.action(({ args, command }) => {
				throw unknownCommand(command, args.script);
			});

		const { stderr } = await captureExecute(app, [""]);

		expect(stderr).toContain('Unknown command "".');
		expect(stderr).not.toContain("Did you mean");
	});

	it("suggests a flag of the command the unknown flag was given to", async () => {
		const app = new Crust("app").extend(didYouMean()).add(
			defineCommand("create", (cmd) =>
				cmd
					.flags({
						template: { type: "string", aliases: ["tpl"] },
						color: { type: "boolean", default: true, aliases: ["ansi"] },
						ok: { type: "boolean" },
						secret: { type: "string", hidden: true },
					})
					.action(() => {}),
			),
		);
		const stderrOf = async (...argv: Array<string>) => (await captureExecute(app, argv)).stderr;

		expect(await captureExecute(app, ["create", "--tempalte", "vue"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown flag "--tempalte". Did you mean "--template"?\n',
			exitCode: 2,
		});
		expect(await stderrOf("create", "--tpll")).toContain('Did you mean "--template"?');
		expect(await stderrOf("create", "--no-colr")).toContain('Did you mean "--no-color"?');
		expect(await stderrOf("create", "--no-ansii")).toContain('Did you mean "--no-color"?');
		expect(await stderrOf("create", "--secrt")).toBe('Error: Unknown flag "--secrt"\n');
		expect(await stderrOf("create", "--zzz")).toBe('Error: Unknown flag "--zzz"\n');
		expect(await stderrOf("create", "-t")).toBe('Error: Unknown flag "-t"\n');
		expect(await stderrOf("create", "-🟦")).toBe('Error: Unknown flag "-🟦"\n');
	});

	it("never suggests the flag the error already names", async () => {
		const app = new Crust("app").extend(didYouMean(), jsonInput(), json()).action(() => {});

		const { stderr } = await captureExecute(app, ["--input", '{"json":true}']);

		expect(stderr).toContain('Flag "--json" is not command input');
		expect(stderr).not.toContain("Did you mean");
	});

	it.each([
		["before", [didYouMean(), json()]],
		["after", [json(), didYouMean()]],
	] as const)(
		"keeps a flag suggestion in the JSON error under --json, listed %s json()",
		async (_, extensions) => {
			const app = new Crust("app")
				.extend(...extensions)
				.command("deploy", (c) => c.flags({ region: { type: "string" } }).action(() => {}));

			const { stderr, exitCode } = await captureExecute(app, [
				"deploy",
				"--regoin",
				"eu",
				"--json",
			]);

			expect(JSON.parse(stderr)).toEqual({
				code: "PARSE",
				message: 'Unknown flag "--regoin". Did you mean "--region"?',
				details: { flag: "regoin", reason: "unknown-flag" },
			});
			expect(exitCode).toBe(2);
		},
	);

	describe.each([
		["before", [didYouMean(), json()]],
		["after", [json(), didYouMean()]],
	] as const)("an unknown command under --json, listed %s json()", (_, extensions) => {
		const app = () =>
			new Crust("app")
				.extend(...extensions)
				.command("math", (m) => m.add(defineCommand("add", (c) => c.action(() => {}))))
				.add(
					defineCommand("deploy", (c) =>
						c.args({ name: "path", type: "string" }).action(({ args, command }) => {
							throw unknownCommand(command, args.path ?? "");
						}),
					),
				);

		it.each([
			[["delpoy", "--json"], "delpoy", ["math", "deploy"], ["app"]],
			[["math", "ad", "--json"], "ad", ["add"], ["app", "math"]],
		])(
			"prints JSON on stderr for routing that fails in %j",
			async (argv, input, available, path) => {
				const { stdout, stderr, exitCode } = await captureExecute(app(), argv);

				expect(stdout).toBe("");
				expect(JSON.parse(stderr)).toEqual({
					code: "COMMAND_NOT_FOUND",
					message: `Unknown command "${input}". Did you mean "${available.at(-1)}"?`,
					details: { input, available, commandPath: path },
				});
				expect(exitCode).toBe(2);
			},
		);

		it("prints JSON for COMMAND_NOT_FOUND an action throws after --json was bound", async () => {
			const { stderr, exitCode } = await captureExecute(app(), ["deploy", "mth", "--json"]);

			expect(JSON.parse(stderr)).toEqual({
				code: "COMMAND_NOT_FOUND",
				message: 'Unknown command "mth".',
				details: { input: "mth", available: [], commandPath: ["app", "deploy"] },
			});
			expect(exitCode).toBe(2);
		});

		it("keeps the text report without --json", async () => {
			expect(await captureExecute(app(), ["delpoy"])).toEqual({
				stdout: "",
				stderr: 'Error: Unknown command "delpoy". Did you mean "deploy"?\n',
				exitCode: 2,
			});
		});
	});

	it("prints JSON for an unknown nested command under a root that takes passthrough words", async () => {
		const app = new Crust("app")
			.extend(didYouMean(), json())
			.args({ name: "words", type: "string", variadic: "passthrough" })
			.command("math", (m) => m.add(defineCommand("add", (c) => c.action(() => {}))))
			.action(() => {});

		const { stderr, exitCode } = await captureExecute(app, ["math", "ad", "--json"]);

		expect(JSON.parse(stderr)).toMatchObject({
			code: "COMMAND_NOT_FOUND",
			message: 'Unknown command "ad". Did you mean "add"?',
		});
		expect(exitCode).toBe(2);
	});

	it("suggests once when an application throws the same error again", async () => {
		const parent = await snapshot(
			new Crust("app").add(defineCommand("deploy", (c) => c.action(() => {}))),
		);
		const error = unknownCommand(parent, "delpoy");
		const rethrowing = new Crust("app").extend(didYouMean(), json()).action(() => {
			throw error;
		});

		await captureExecute(rethrowing, ["--json"]);
		const { stderr } = await captureExecute(rethrowing, ["--json"]);

		expect(JSON.parse(stderr)).toMatchObject({
			message: 'Unknown command "delpoy". Did you mean "deploy"?',
		});
	});

	it("keeps the text report when --json is typed but json() is not installed", async () => {
		const app = new Crust("app")
			.extend(didYouMean())
			.add(defineCommand("deploy", (c) => c.action(() => {})));

		const { stderr } = await captureExecute(app, ["delpoy", "--json"]);

		expect(stderr).toBe('Error: Unknown command "delpoy". Did you mean "deploy"?\n');
	});
});
