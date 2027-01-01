import { PassThrough } from "node:stream";
import { stripVTControlCharacters as stripAnsi } from "node:util";

import { parseJsonText } from "@crustjs/utils/json";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { didYouMean } from "../../src/extensions/did-you-mean.ts";
import { help, helpCommand, renderHelp } from "../../src/extensions/help.ts";
import { json } from "../../src/extensions/json.ts";
import { noColor } from "../../src/extensions/no-color.ts";
import {
	snapshot as snapshotApp,
	execute,
	bindInput,
	run as runApp,
	CrustError,
	defineCommand,
	defineContext,
	defineExtension,
} from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { defined } from "../support/helpers.ts";

/** A Standard Schema for a string token: one of `values`, or `fallback` when missing; required without one. */
function stringSchema(values?: ReadonlyArray<string>, fallback?: string) {
	const jsonSchema = () => ({ type: "string", ...(values && { enum: values }), default: fallback });
	return {
		"~standard": {
			version: 1 as const,
			vendor: "test",
			validate: (value: unknown) =>
				value === undefined && fallback === undefined
					? { issues: [{ message: "Required" }] }
					: { value: value ?? fallback },
			jsonSchema: { input: jsonSchema, output: jsonSchema },
		},
	};
}

afterEach(() => {
	vi.unstubAllEnvs();
});

function lateSkillExtension() {
	return defineExtension("late-skill").add(
		defineCommand("skill", { description: "Manage agent skills" })
			.add(defineCommand("update", { description: "Update installed skills" }).action(() => {}))
			.action(() => {}),
	);
}

const leaf = (name: string) =>
	defineCommand(name, { description: `The ${name} command` }).action(() => {});

describe("help", () => {
	it("renderHelp honors only and except audiences", async () => {
		const other = "acme:other";
		const snapshot = await snapshotApp(
			defineCommand("demo", {
				sections: [
					{ title: "Help only", body: "visible", only: [help] },
					{ title: "Other only", body: "hidden", only: [other] },
					{ title: "Not help", body: "hidden", except: [help] },
				],
			}),
		);
		const output = stripAnsi(await renderHelp(snapshot));
		expect(output).toContain("Help only:");
		expect(output).not.toContain("Other only:");
		expect(output).not.toContain("Not help:");
	});

	it("renderHelp styles sections and preserves plain-text structure", async () => {
		// Force colors on so the ANSI assertion is deterministic in non-TTY
		// test environments (e.g. CI). Reset via afterEach.
		vi.stubEnv("NO_COLOR", undefined);
		vi.stubEnv("FORCE_COLOR", "3");

		const command = defineCommand("app", { description: "Test app" })
			.flags({
				verbose: {
					type: "boolean",
					short: "v",
					description: "Enable verbose logging",
					default: true,
				},
				port: {
					type: "number",
					description: "Port number",
					default: 3000,
				},
			})
			.args({
				name: "dir",
				type: "string",
				description: "Output directory",
				default: ".",
			})
			.add(defineCommand("build", { description: "Build the project" }));

		const output = await renderHelp(await snapshotApp(command));
		const plain = stripAnsi(output);

		expect(plain).toContain("Usage:");
		expect(plain).toContain("Commands:");
		expect(plain).toContain("Arguments:");
		expect(plain).toContain("Options:");
		expect(plain).toContain("-v, --verbose, --no-verbose");
		expect(plain).toContain("[default: true]");
		expect(plain).toContain("[default: 3000]");
		expect(plain).toContain('[default: "."]');

		// Usage is colored per part: path green, placeholders cyan, args yellow
		// (dim when optional) — not one span.
		const usageLine = output.split("\n").find((line) => stripAnsi(line).startsWith("  app"));
		expect(usageLine).toContain("\u001b[32mapp\u001b["); // green path
		expect(usageLine).toContain("\u001b[36m<command>\u001b["); // cyan placeholder
		expect(usageLine).toContain("\u001b[36m[options]\u001b["); // cyan placeholder
		expect(usageLine).toContain("\u001b[2m\u001b[33m[dir]\u001b[");
	});

	it("renderHelp shows a value placeholder after value flags only, and ... after repeatable ones", async () => {
		const command = defineCommand("app").flags({
			memory: { type: "string", valueName: "bytes", description: "Memory limit" },
			count: { type: "number", short: "c", description: "Number of times", default: 1 },
			mode: { type: "string", choices: ["fast", "slow"], description: "Execution mode" },
			tag: { type: "string", short: "t", multiple: true, description: "Tag" },
			out: { type: "path", description: "Output file" },
			force: { type: "boolean", short: "f", description: "Force it" },
			cache: { type: "boolean", default: true, description: "Use the cache" },
			verbose: { type: "count", short: "v", description: "More output" },
			port: { type: "integer", env: ["APP_PORT", "PORT"], description: "Port" },
		});

		const lines = stripAnsi(await renderHelp(await snapshotApp(command))).split("\n");

		expect(lines).toContain("  -c, --count <number>         Number of times [default: 1]");
		expect(lines).toContain("  --mode <string>              Execution mode [choices: fast, slow]");
		expect(lines).toContain("  --memory <bytes>             Memory limit");
		expect(lines).toContain("  -t, --tag <string>...        Tag");
		expect(lines).toContain("  --out <path>                 Output file");
		expect(lines).toContain("  -f, --force                  Force it");
		expect(lines).toContain("  --cache, --no-cache          Use the cache [default: true]");
		expect(lines).toContain("  -v, --verbose...             More output");
		expect(lines).toContain("  --port <integer>             Port [env: APP_PORT, PORT]");
	});

	it('renderHelp shows an "afterDoubleDash" argument after -- and [options]', async () => {
		const command = defineCommand("run")
			.flags({ watch: { type: "boolean", description: "Watch" } })
			.args(
				{ name: "task", type: "string", required: true },
				{ name: "pkgs", type: "string", variadic: true },
				{ name: "extra", type: "string", variadic: "afterDoubleDash", description: "Extra" },
			);

		const lines = stripAnsi(await renderHelp(await snapshotApp(command))).split("\n");

		expect(lines).toContain("  run <task> [pkgs...] [options] [-- <extra>...]");
		expect(lines).toContain("  [-- <extra>...]    Extra");
	});

	it("renderHelp widens a column to fit its longest label", async () => {
		const command = defineCommand("app").flags({
			"output-directory": {
				type: "string",
				short: "o",
				aliases: ["outdir"],
				description: "Where to write",
			},
			force: { type: "boolean", short: "f", description: "Force it" },
		});

		const lines = stripAnsi(await renderHelp(await snapshotApp(command))).split("\n");
		const long = lines.find((line) => line.includes("--output-directory"));
		const short = lines.find((line) => line.includes("--force"));

		expect(long).toBe("  -o, --output-directory, --outdir <string>  Where to write");
		expect(short?.indexOf("Force it")).toBe(long?.indexOf("Where to write"));
	});

	it("lists a Context's owned flags only on commands that parse them", async () => {
		const config = defineContext("config")
			.flags({ region: { type: "string", description: "API region" } })
			.setup(({ flags }) => flags.region);
		const api = defineContext("api")
			.use(config)
			.flags({ "api-url": { type: "string", description: "API base URL" } })
			.setup(({ flags }) => flags["api-url"]);
		const app = defineCommand("app")
			.extend(help())
			.provide(config(), api())
			.add(
				defineCommand("status")
					.use(api)
					.action(() => {}),
				defineCommand("version").action(() => {}),
			)
			.add(
				defineCommand("deploy")
					.use(api)
					.action(() => {}),
			);
		const helpFor = async (command: string) =>
			(await captureExecute(app, [command, "--help"])).stdout;

		for (const command of ["status", "deploy"]) {
			const output = await helpFor(command);
			expect(output).toContain("--api-url <string>");
			expect(output).toContain("--region <string>");
		}
		const version = await helpFor("version");
		expect(version).toContain("--help");
		expect(version).not.toContain("--api-url");
		expect(version).not.toContain("--region");
	});

	it("help extension prints a bare group's help, and checks any input typed to it", async () => {
		const app = defineCommand("app")
			.extend(help())
			.flags({
				level: { type: "string", choices: ["debug", "info"] },
				token: { type: "string", required: true },
			})
			.add(defineCommand("build").action(() => {}));

		const bare = await captureExecute(app, []);
		expect(bare.exitCode).toBe(0);
		expect(bare.stdout).toContain("Commands:");

		const invalid = await captureExecute(app, ["--token", "t", "--level", "bogus"]);
		expect(invalid.exitCode).toBe(2);
		expect(invalid.stdout).toBe("");
		expect(invalid.stderr).toContain("--level");
	});

	it("lists every command without building any, even when a sibling declaration throws", async () => {
		const built: Array<string> = [];
		const app = defineCommand("app")
			.extend(help())
			.add(
				defineCommand("build", { description: "Build it", aliases: ["b"] }).defer((cmd) => {
					built.push("build");
					return cmd.action(() => {});
				}),
				defineCommand("broken", { description: "Broken declaration" }).defer(() => {
					built.push("broken");
					throw new Error("broken declaration");
				}),
				defineCommand("secret", { hidden: true }).defer((cmd) => {
					built.push("secret");
					return cmd;
				}),
			);

		const { stdout, exitCode } = await captureExecute(app, ["--help"]);

		expect(exitCode).toBe(0);
		expect(stdout).toMatch(/build \(b\)\s+Build it/);
		expect(stdout).toMatch(/broken\s+Broken declaration/);
		expect(stdout).not.toContain("secret");
		expect(built).toEqual([]);
	});

	it("renders the current command's metadata sections after Global options", async () => {
		const app = defineCommand("app", {
			sections: [{ title: "Root notes", body: "Root body" }],
		})
			.extend(
				defineExtension("docs").sections(() => [
					{
						command: ["build"],
						title: "Build notes",
						body: "Build body\nSecond line",
					},
				]),
			)
			.extend(help())
			.add(
				defineCommand("build", {
					sections: [{ title: "Build notes", body: "Authored body" }],
				}).action(() => {}),
			);

		const outcome = await runApp(app, []);
		expect(outcome.status).toBe("handled");
		const rootOutput = stripAnsi(outcome.stdout);
		expect(rootOutput).toContain("Root notes:\n  Root body");
		expect(rootOutput).not.toContain("Build notes:");
		expect(rootOutput).toMatch(/Global options:.*Root notes:/s);

		const buildOutput = (await captureExecute(app, ["build", "--help"])).stdout;
		expect(buildOutput).toContain("Build notes:\n  Authored body\n  Build body\n  Second line");
		expect(buildOutput.match(/Build notes:/g)).toHaveLength(1);
		expect(buildOutput).not.toContain("Root notes:");
		expect(buildOutput).toMatch(/Global options:.*Build notes:/s);
	});

	it("help extension shows help instead of error when --help is used with missing required arg", async () => {
		const app = defineCommand("app")
			.extend(help())
			.add(
				defineCommand("create")
					.args({ name: "name", type: "string", required: true })
					.action(() => {}),
			);

		const { stdout, stderr, exitCode } = await captureExecute(app, ["create", "--help"]);

		expect(stdout).toContain("create");
		expect(stdout).toContain("Usage:");
		expect(stderr).toBe("");
		expect(exitCode).toBe(0);
	});

	it("help extension shows help instead of an invalid flag value from argv or env", async () => {
		const actions: Array<string> = [];
		const port = { type: "number", default: 3000, env: "PORT" } as const;
		const app = defineCommand("app")
			.extend(help())
			.flags({ port })
			.add(
				defineCommand("serve")
					.flags({ port, mode: { type: "string", choices: ["fast", "safe"] } })
					.action(() => void actions.push("serve")),
			)
			.action(() => void actions.push("root"));

		const cases = [
			["--port", "abc", "--help"],
			["--help", "--port", "abc"],
			["serve", "--port", "abc", "--help"],
			["serve", "--help", "--mode", "slow"],
		];
		for (const argv of cases) {
			const { stdout, stderr, exitCode } = await captureExecute(app, argv);
			expect(stdout, argv.join(" ")).toContain("Usage:");
			expect(stderr).toBe("");
			expect(exitCode).toBe(0);
		}

		const env = { PORT: "abc" };
		for (const argv of [["--help"], ["serve", "--help"]]) {
			const { stdout, stderr, exitCode } = await captureExecute(app, argv, { env });
			expect(stdout, argv.join(" ")).toContain("Usage:");
			expect(stderr).toBe("");
			expect(exitCode).toBe(0);
		}

		const failed = await captureExecute(app, ["serve"], { env });
		expect(failed.stderr).toContain("Expected a number for --port (from $PORT).");
		expect(failed.exitCode).toBe(2);
		expect(actions).toEqual([]);
	});

	it("help extension supports subcommands injected after its setup", async () => {
		const app = defineCommand("app")
			.extend(help())
			.extend(lateSkillExtension())
			.action(() => {});

		const { stdout, stderr, exitCode } = await captureExecute(app, ["skill", "--help"]);

		expect(stdout).toContain("Manage agent skills");
		expect(stdout).toContain("--help");
		expect(stderr).toBe("");
		expect(exitCode).toBe(0);
	});

	it("renderHelp renders aliases inline next to the canonical command name", async () => {
		const command = defineCommand("app").add(
			defineCommand("issue", {
				description: "Manage issues",
				aliases: ["issues", "i"],
			}).action(() => {}),
		);

		const plain = stripAnsi(await renderHelp(await snapshotApp(command)));
		expect(plain).toContain("Commands:");
		expect(plain).toContain("issue (issues, i)");
		expect(plain).toContain("Manage issues");
	});

	it("renderHelp hides hidden flags, marks deprecated ones, and shows exclusive groups in usage", async () => {
		const command = defineCommand("app")
			.flags({
				secret: { type: "string", hidden: true, description: "Internal" },
				old: { type: "string", deprecated: "Use --new.", description: "Old input" },
				scope: {
					type: "exclusive",
					required: true,
					flags: { "org-id": { type: "string" }, all: { type: "boolean", description: "All" } },
				},
			})
			.add(defineCommand("scan", { deprecated: "Use scout.", description: "Scan" }))
			.action(() => {});

		const plain = stripAnsi(await renderHelp(await snapshotApp(command)));
		const lines = plain.split("\n");
		expect(lines).toContain("  app (--org-id <string> | --all) [options]");
		expect(lines).toContain("  scan       Scan [deprecated: Use scout.]");
		expect(lines).toContain("  --old <string>               Old input [deprecated: Use --new.]");
		expect(lines).toContain("  --all                        All");
		expect(plain).not.toContain("secret");
	});

	it("renderHelp omits the COMMANDS section when every subcommand is hidden", async () => {
		const command = defineCommand("app")
			.add(defineCommand("__complete", { hidden: true, description: "Internal" }).action(() => {}))
			.action(() => {});

		const plain = stripAnsi(await renderHelp(await snapshotApp(command)));
		expect(plain).not.toContain("Commands:");
		expect(plain).not.toContain("__complete");
	});

	it("renderHelp surfaces the `env` variable name after the description, never its value", async () => {
		vi.stubEnv("APP_TOKEN", "private-token-value");
		const command = defineCommand("app")
			.flags({
				token: {
					type: "string",
					env: "APP_TOKEN",
					default: "anon",
					description: "API token",
				},
			})
			.action(() => {});
		const plain = stripAnsi(await renderHelp(await snapshotApp(command)));
		const tokenLine = plain.split("\n").find((l) => l.includes("--token"));
		expect(tokenLine).toContain('API token [env: APP_TOKEN] [default: "anon"]');
		expect(plain).not.toContain("private-token-value");
	});

	it("renderHelp reads no env or deprecated annotation from an Extension's argument field", async () => {
		const owned = { env: { hint: "local" }, deprecated: "x" };
		// The types reject `env` and `deprecated` on an argument, so they are added after its type is fixed, as the keys an Extension owns.
		const arg = { name: "file", type: "string" as const, description: "The file" };
		Object.assign(arg, owned);
		const app = defineCommand("app")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `env` and `deprecated` are keys no package adds to arguments; owning them lets the argument below carry them
			.extend(defineExtension("owner").owns("env" as never, "deprecated" as never))
			.args(arg)
			.action(() => {});
		const plain = stripAnsi(await renderHelp(await snapshotApp(app)));
		expect(plain).toMatch(/\[file\] +The file$/m);
	});

	it("renderHelp leads with examples and the command's own aliases, and shows a schema's choices and default", async () => {
		const snapshot = await snapshotApp(
			defineCommand("app").add(
				defineCommand("install", {
					aliases: ["i"],
					examples: ["app install react", "app i -D vitest"],
				})
					.args({ name: "pkg", schema: stringSchema() })
					.flags({ save: { type: "string", schema: stringSchema(["prod", "dev"], "prod") } })
					.action(() => {}),
			),
		);
		const install = defined(snapshot.subCommands.install, "the install command");
		const plain = stripAnsi(await renderHelp(install, ["app", "install"]));
		expect(plain).toContain(
			[
				"Usage:",
				"  app install <pkg> [options]",
				"",
				"Examples:",
				"  app install react",
				"  app i -D vitest",
				"",
				"Aliases:",
				"  i",
			].join("\n"),
		);
		expect(plain).toContain('--save <string>              [default: "prod"] [choices: prod, dev]');
	});

	it("renderHelp marks a required flag and a schema-required flag [required]", async () => {
		const snapshot = await snapshotApp(
			defineCommand("app")
				.flags({
					token: { type: "string", required: true, description: "Token" },
					tag: { type: "string", schema: stringSchema() },
					opt: { type: "string", description: "Optional" },
				})
				.action(() => {}),
		);
		const plain = stripAnsi(await renderHelp(snapshot, ["app"]));
		expect(plain).toMatch(/ --token <string> +Token \[required\]$/m);
		expect(plain).toMatch(/ --tag <string> +\[required\]$/m);
		expect(plain).toMatch(/ --opt <string> +Optional$/m);
	});

	it("renderHelp lists .group() headings in code order, then Additional commands, Options, and Global options", async () => {
		const app = defineCommand("app")
			.extend(help())
			.add(leaf("misc"))
			.group("Core commands", (g) => g.add(leaf("deploy"), leaf("logs")))
			.group("Resources", (g) => g.flags({ memory: { type: "string", description: "Memory" } }))
			.flags({ verbose: { type: "boolean", description: "Verbose" } })
			.action(() => {});
		const plain = (await captureExecute(app, ["--help"])).stdout;
		const headings = plain.split("\n").filter((line) => /^\S.*:$/.test(line));
		expect(headings).toEqual([
			"Usage:",
			"Core commands:",
			"Additional commands:",
			"Options:",
			"Resources:",
			"Global options:",
		]);
		expect(plain).toContain("Global options:\n  -h, --help                   Show help");
		expect(plain).toContain("Options:\n  --verbose                    Verbose");
	});

	it("renderHelp wraps descriptions to the given width, else its output's, and --help to stdout's", async () => {
		const app = defineCommand("app")
			.extend(help())
			.flags({ name: { type: "string", description: "one two three four five six seven" } })
			.action(() => {});
		const wrapped =
			"  --name <string>              one two three four\n                               five six seven";
		const snapshot = await snapshotApp(app);
		for (const options of [{ columns: 50, output: { columns: 30 } }, { output: { columns: 50 } }]) {
			expect(stripAnsi(await renderHelp(snapshot, undefined, options))).toContain(wrapped);
		}
		const { stdout } = await captureExecute(app, ["--help"], { isTTY: true, columns: 50 });
		expect(stdout).toContain(wrapped);
	});

	it("drops an Extension section's own colors under NO_COLOR", async () => {
		vi.stubEnv("FORCE_COLOR", undefined);
		vi.stubEnv("NO_COLOR", "1");
		const snapshot = await snapshotApp(
			defineCommand("app").extend(
				defineExtension("docs").sections(() => [
					{ command: [], title: "Templates", body: "\u001b[34mvue-ts\u001b[39m" },
				]),
			),
		);
		expect(await renderHelp(snapshot)).toContain("Templates:\n  vue-ts");
	});

	it("moves descriptions below their labels when fewer than 16 columns are left for them", async () => {
		const app = defineCommand("app")
			.extend(help())
			.flags({
				name: { type: "string", short: "n", description: "one two three four five six seven" },
			})
			.action(() => {});
		const { stdout } = await captureExecute(app, ["--help"], { isTTY: true, columns: 40 });
		expect(stdout).toContain(
			"Options:\n  -n, --name <string>\n      one two three four five six seven\n",
		);
		expect(Math.max(...stdout.split("\n").map((line) => line.length))).toBeLessThanOrEqual(40);
	});

	it("styles help for the terminal it writes to", async () => {
		// A description that carries its own styling, as one built with `@crustjs/style` at load does.
		const app = defineCommand("app", { description: "Test \u001b[31mapp\u001b[39m" })
			.extend(help(), helpCommand())
			.flags({ name: { type: "string", description: "Name" } })
			.action(() => {});

		const styled = await captureExecute(app, ["--help"], { isTTY: true, env: {}, raw: true });
		expect(styled.stdout).toContain("\u001b[1m");
		expect(styled.stdout).toContain("\u001b[31mapp");
		// The `help` command prints for the same stream as the flag.
		const command = await captureExecute(app, ["help"], { isTTY: true, env: {}, raw: true });
		expect(command.stdout).toBe(styled.stdout);
		const piped = await captureExecute(app, ["--help"], { env: {}, raw: true });
		expect(piped.stdout).toBe(stripAnsi(styled.stdout));
		// A terminal that takes no ANSI gets none.
		const dumb = await captureExecute(app, ["--help"], {
			isTTY: true,
			env: { TERM: "dumb" },
			raw: true,
		});
		expect(dumb.stdout).toBe(stripAnsi(styled.stdout));
	});

	it("drops only colors under NO_COLOR on a terminal", async () => {
		const app = defineCommand("app", {
			description: "\u001B[1;31mbold red\u001B[0m, \u001B[38;5;196;4m256\u001B[39;24m",
			examples: ["\u001B[38;2;1;2;3mtruecolor\u001B[39m \u001B[38:5:9mcolon\u001B[m"],
			sections: [{ title: "Notes", body: "\u001B[4;34mlinked\u001B[24;39m" }],
		})
			.extend(help())
			.flags({ name: { type: "string", default: "x", description: "\u001B[92mName\u001B[39m" } })
			.action(() => {});

		const { stdout } = await captureExecute(app, ["--help"], {
			isTTY: true,
			env: { NO_COLOR: "1" },
			raw: true,
		});

		// Help's own bold and dim stay, as `@crustjs/style` keeps them, and so do an author's.
		expect(stdout).toContain(
			"\u001B[1mapp\u001B[22m - \u001B[2m\u001B[1mbold red\u001B[0m, \u001B[4m256\u001B[24m\u001B[22m\n",
		);
		expect(stdout).toContain("\u001B[1mExamples:\u001B[22m\n  truecolor colon\u001B[m\n");
		expect(stdout).toContain('Name \u001B[2m[default: "x"]\u001B[22m\n');
		expect(stdout).toContain("\u001B[1mNotes:\u001B[22m\n  \u001B[4mlinked\u001B[24m");
	});

	it("help wins over a mistyped flag when -h or --help is its own word before --", async () => {
		const app = defineCommand("app")
			.extend(help())
			.add(
				defineCommand("deploy", { description: "Deploy" })
					.flags({ force: { type: "boolean" } })
					.action(() => {}),
			);

		for (const argv of [
			["deploy", "--forc", "--help"],
			["deploy", "-h", "--forc"],
		]) {
			const { stdout, stderr, exitCode } = await captureExecute(app, argv);
			expect(stdout, argv.join(" ")).toContain("app deploy - Deploy");
			expect(stderr).toBe("");
			expect(exitCode).toBe(2);
		}
		const afterSeparator = await captureExecute(app, ["deploy", "--forc", "--", "--help"]);
		expect(afterSeparator.stdout).toBe("");
		expect(afterSeparator.stderr).toContain("--forc");
		expect(afterSeparator.exitCode).toBe(2);
		const unknownCommand = await captureExecute(app, ["deplyo", "--help"]);
		expect(unknownCommand.stdout).toBe("");
		expect(unknownCommand.exitCode).toBe(2);
	});

	it("reads -h as Core's parser does after a mistyped flag", async () => {
		const app = defineCommand("app")
			.extend(help())
			.add(
				defineCommand("deploy", { description: "Deploy" })
					.flags({
						verbose: { type: "boolean", short: "v" },
						port: { type: "number", short: "p" },
					})
					.action(() => {}),
			)
			.add(
				defineCommand("exec", { description: "Exec" })
					.args({ name: "words", type: "string", variadic: "passthrough" })
					.action(() => {}),
			);

		// A cluster of declared shorts gives each of them.
		const cluster = await captureExecute(app, ["deploy", "--forc", "-vh"]);
		expect(cluster.stdout).toContain("app deploy - Deploy");
		expect(cluster.exitCode).toBe(2);
		// One undeclared short makes the whole cluster malformed, its `h` included.
		const invalid = await captureExecute(app, ["deploy", "-xh"]);
		expect(invalid).toEqual({ stdout: "", stderr: 'Error: Unknown flag "-x"\n', exitCode: 2 });
		// A cluster missing its last short's value is malformed too; a separate `-h` is not.
		const missingValue = await captureExecute(app, ["deploy", "-hp"]);
		expect(missingValue).toEqual({
			stdout: "",
			stderr: 'Error: Missing value for flag "--port"\n',
			exitCode: 2,
		});
		const separate = await captureExecute(app, ["deploy", "-p", "-h"]);
		expect(separate.stdout).toContain("app deploy - Deploy");
		expect(separate.exitCode).toBe(2);
		// After the first passthrough word, `--help` belongs to the wrapped command.
		const passthrough = await captureExecute(app, ["exec", "--bogus", "tool", "--help"]);
		expect(passthrough).toEqual({
			stdout: "",
			stderr: 'Error: Unknown flag "--bogus"\n',
			exitCode: 2,
		});
	});

	it("leaves a PARSE error an action throws alone when `help` was bound, not typed", async () => {
		const binder = defineExtension("binder").setup((ctx) => {
			bindInput(ctx, { flags: { help: true } });
		});
		const app = defineCommand("app")
			.extend(help(), binder)
			.action(() => {
				throw new CrustError("PARSE", "bad input");
			});

		expect(await captureExecute(app, [])).toEqual({
			stdout: "",
			stderr: "Error: bad input\n",
			exitCode: 2,
		});
	});

	it("styles standalone help for process.stdout, and for a given stream instead", async () => {
		vi.stubEnv("FORCE_COLOR", undefined);
		vi.stubEnv("NO_COLOR", undefined);
		vi.stubEnv("TERM", "xterm");
		const stdoutIsTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
		Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: true });
		try {
			const snapshot = await snapshotApp(defineCommand("app").action(() => {}));
			expect(await renderHelp(snapshot)).toContain("\u001b[1mapp\u001b[22m");
			expect(await renderHelp(snapshot, undefined, { columns: 50 })).toContain("\u001b[1m");
			// A redirected Node.js stream reports no `isTTY` at all.
			expect(await renderHelp(snapshot, undefined, { output: new PassThrough() })).not.toContain(
				"\u001b[",
			);
			expect(await renderHelp(snapshot, undefined, { output: { isTTY: true } })).toContain(
				"\u001b[1m",
			);
		} finally {
			if (stdoutIsTTY) {
				Object.defineProperty(process.stdout, "isTTY", stdoutIsTTY);
			} else {
				Reflect.deleteProperty(process.stdout, "isTTY");
			}
		}
	});

	it("help that wins over a mistyped flag follows a typed --no-color or --color", async () => {
		const app = defineCommand("app", {
			sections: [{ title: "Notes", body: "\u001b[31mred\u001b[39m" }],
		})
			.extend(help())
			.extend(noColor())
			.action(() => {});

		const plain = await captureExecute(app, ["--typo", "--no-color", "--help"], {
			env: { FORCE_COLOR: "1" },
			raw: true,
		});
		expect(plain.exitCode).toBe(2);
		expect(plain.stdout).toContain("Notes:");
		expect(plain.stdout).not.toContain("\u001b[");
		const colored = await captureExecute(app, ["--color", "--typo", "--help"], {
			env: { NO_COLOR: "1" },
			raw: true,
		});
		expect(colored.exitCode).toBe(2);
		expect(colored.stdout).toContain("\u001b[31mred");
	});

	it.each(["help first", "json first"])(
		"prints the JSON error for a mistyped flag under --json and --help (%s)",
		async (order) => {
			const base = defineCommand("app");
			const app = (
				order === "help first" ? base.extend(help(), json()) : base.extend(json(), help())
			).action(() => {});

			expect(await captureExecute(app, ["--bogus", "--json", "--help"])).toEqual({
				stdout: "",
				stderr: `${JSON.stringify({
					code: "PARSE",
					message: 'Unknown flag "--bogus"',
					details: { flag: "bogus", reason: "unknown-flag" },
				})}\n`,
				exitCode: 2,
			});
		},
	);

	it.each(["before", "after"])(
		"help({ onUnknownCommand: true }) prints the error and the help to stderr, didYouMean() %s",
		async (order) => {
			const shown = help({ onUnknownCommand: true });
			const app = defineCommand("app")
				.extend(...(order === "before" ? [didYouMean(), shown] : [shown, didYouMean()]))
				.add(
					defineCommand("db", { description: "Database" }).add(leaf("migrate")).add(leaf("seed")),
				);

			const { stdout, stderr, exitCode } = await captureExecute(app, ["db", "migrat"]);

			expect(stdout).toBe("");
			expect(stderr).toMatch(
				/^Error: Unknown command "migrat"\. Did you mean "migrate"\?\n\napp db - Database\n/,
			);
			expect(stderr).toContain("The seed command");
			expect(exitCode).toBe(2);
			// The renderer `--json` selects prints the error instead.
			const asJson = await captureExecute(app.extend(json()), ["db", "migrat", "--json"]);
			expect(JSON.parse(asJson.stderr)).toMatchObject({ code: "COMMAND_NOT_FOUND" });
		},
	);

	it("leaves an unknown command to Core's error line without onUnknownCommand", async () => {
		const app = defineCommand("app").extend(help()).add(leaf("deploy"));

		expect(await captureExecute(app, ["deplyo"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown command "deplyo".\n',
			exitCode: 2,
		});
	});

	it.each(["before", "after"])(
		"styles the help after an unknown command for stderr under a typed --no-color, noColor() %s",
		async (order) => {
			const shown = help({ onUnknownCommand: true });
			const app = defineCommand("app")
				.extend(...(order === "before" ? [noColor(), shown] : [shown, noColor()]))
				.add(leaf("deploy"));

			vi.stubEnv("FORCE_COLOR", undefined);
			vi.stubEnv("NO_COLOR", undefined);
			vi.stubEnv("COLORTERM", undefined);
			vi.stubEnv("TERM", "xterm");
			// Stdout redirected, stderr a terminal: the help is styled for the stream it goes to.
			const run = async (argv: Array<string>) => {
				let stderr = "";
				const exitCode = await execute(app, {
					argv,
					io: {
						stdout: { write: () => {}, isTTY: false },
						stderr: { write: (chunk) => void (stderr += String(chunk)), isTTY: true },
					},
				});
				return { stderr, exitCode };
			};
			const cyan = "\u001b[36m";
			expect((await run(["deplyo"])).stderr).toContain(cyan);
			vi.stubEnv("FORCE_COLOR", "1");
			const plain = await run(["deplyo", "--no-color"]);
			expect(plain.stderr).toContain("Usage:");
			expect(plain.stderr).not.toContain(cyan);
			expect(plain.exitCode).toBe(2);
		},
	);

	it("help() leaves the word help available as a positional argument", async () => {
		const app = defineCommand("app")
			.extend(help())
			.args({ name: "file", type: "string" })
			.action(({ args, stdout }) => stdout(args.file ?? ""));
		expect((await captureExecute(app, ["help"])).stdout).toBe("help\n");
	});
});

describe("helpCommand", () => {
	const base = defineCommand("app").add(
		defineCommand("db").add(
			defineCommand("migrate", { aliases: ["m"], description: "Run migrations" }).action(() => {}),
		),
	);

	it.each(["flag first", "command first"])("prints the same help as --help (%s)", async (order) => {
		const app =
			order === "flag first"
				? base.extend(help(), helpCommand())
				: base.extend(helpCommand(), help());
		const viaCommand = await captureExecute(app, ["help", "db", "m"]);
		const viaFlag = await captureExecute(app, ["db", "migrate", "--help"]);
		expect(viaCommand.exitCode).toBe(0);
		expect(viaCommand.stdout).toBe(viaFlag.stdout);
		const root = (await captureExecute(app, ["help"])).stdout;
		expect(root).toBe((await captureExecute(app, ["--help"])).stdout);
		expect(root).toMatch(/help\s+Show help for a command/);
		expect((await captureExecute(app, ["help", "--help"])).stdout).toContain(
			"app help [command...] [options]",
		);
	});

	it("returns text or JSON without installing --help or a no-action handler", async () => {
		const app = base.extend(helpCommand());
		expect((await captureExecute(app, ["--help"])).stderr).toContain('Unknown flag "--help"');
		expect((await captureExecute(app, [])).stderr).toContain("Missing command");
		const unknown = await captureExecute(app, ["help", "nope"]);
		expect(unknown.stderr).toContain('Unknown command "nope"');
		expect(unknown.exitCode).toBe(2);

		const typed = await runApp(app, ["help"], { args: { command: ["db"] } });
		expect(stripAnsi(typed.stdout)).toContain("app db");
		expect(typed.status === "completed" && stripAnsi(typed.result ?? "")).toContain("app db");
		const asJson = await captureExecute(app.extend(json()), ["help", "db", "--json"]);
		expect(asJson.stderr).toBe("");
		const helpText = parseJsonText(asJson.stdout);
		if (typeof helpText !== "string") {
			throw new Error(`Expected the help text as a JSON string: ${asJson.stdout}`);
		}
		expect(stripAnsi(helpText)).toContain("migrate (m)  Run migrations");
	});

	it("keeps the help audience but identifies the renamed command to preRun by its own id", async () => {
		const seen: Array<string | undefined> = [];
		const gate = defineExtension("gate").preRun(({ command }) => {
			seen.push(command.extension);
		});
		const app = defineCommand("app", {
			sections: [
				{ title: "Help only", body: "visible", only: [help] },
				{ title: "Not help", body: "hidden", except: [help] },
			],
		}).extend(gate, helpCommand({ commandName: "docs" }));

		const { stdout, exitCode } = await captureExecute(app, ["docs"]);
		expect(exitCode).toBe(0);
		expect(stdout).toContain("Help only:");
		expect(stdout).not.toContain("Not help:");
		expect(helpCommand.id).not.toBe(help.id);
		expect(seen).toEqual([helpCommand.id]);
		expect((await captureExecute(app, ["help"])).exitCode).toBe(2);
	});
});
