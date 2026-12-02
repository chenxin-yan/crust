import { Crust, CrustError, defineContext, defineExtension, unknownCommand } from "@crustjs/core";
import type { AnyCrust } from "@crustjs/core";
import { captureExecute } from "@crustjs/testing";
import { jsonErrorDetails } from "@crustjs/utils/json";
import type { StandardSchema } from "@crustjs/utils/schema";
import { describe, expect, it } from "vite-plus/test";

import { help } from "./help.ts";
import { json } from "./json.ts";

class DeployError extends Error {
	override name = "DeployError";
	readonly region = "us-east-1";
}

function appReturning(result: () => unknown) {
	return new Crust("app").extend(json()).action(({ stdout }) => {
		stdout("working");
		return result();
	});
}

/** A Standard Schema without Standard JSON Schema support: declaring it is what counts. */
const anything: StandardSchema = {
	"~standard": { version: 1, vendor: "crust-test", validate: (value) => ({ value }) },
};

/** An app whose action prints for humans with `stdout()` and declares `.output()`. */
function outputAppReturning(result: () => unknown) {
	return new Crust("app")
		.extend(json())
		.output(anything)
		.action(({ stdout }) => {
			stdout("table row 1");
			stdout("table row 2");
			return result();
		});
}

const disposeFails = defineContext("resource").setup(() => ({
	[Symbol.dispose]() {
		throw new Error("dispose");
	},
}));

/** A second failing disposal: together with `disposeFails`, cleanup fails as one SuppressedError. */
const cacheFails = defineContext("cache").setup(() => ({
	[Symbol.dispose]() {
		throw new CrustError("PARSE", "cache close failed");
	},
}));

/** `execute()` with a caller signal, restoring the exit code it sets. */
async function executeWithSignal(app: AnyCrust, argv: Array<string>, signal: AbortSignal) {
	const stdout: Array<string> = [];
	const stderr: Array<string> = [];
	const previous = process.exitCode;
	try {
		const exitCode = await app.execute({
			argv,
			io: {
				stdout: { write: (chunk) => void stdout.push(String(chunk).replace(/\n$/, "")) },
				stderr: { write: (chunk) => void stderr.push(String(chunk).replace(/\n$/, "")) },
			},
			signal,
		});
		return { stdout, stderr, exitCode };
	} finally {
		process.exitCode = previous;
	}
}

describe("json", () => {
	it("prints the action result as JSON on stdout and moves action output to stderr", async () => {
		const app = new Crust("app").extend(json()).action(({ stdout, stderr }) => {
			stdout("working");
			stderr("warning");
			return { id: 7, tags: ["a"] };
		});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: '{"id":7,"tags":["a"]}\n',
			stderr: "working\nwarning\n",
			exitCode: 0,
		});
	});

	// Core holds action-side output until the renderer is chosen after every setup.
	it.each(["json first", "json last"])(
		"moves Context stdout written in another Extension's setup to stderr (%s)",
		async (order) => {
			const logger = defineContext("logger").setup(({ stdout }) => {
				stdout("logger:setup");
				return stdout;
			});
			const early = defineExtension("early")
				.provide(logger())
				.use(logger)
				.setup(async ({ ctx }) => void (await ctx.logger));
			const base = new Crust("app");
			const app = (
				order === "json first" ? base.extend(json(), early) : base.extend(early, json())
			).command("log", (cmd) =>
				cmd.use(logger).action(async ({ ctx }) => {
					(await ctx.logger)("logger:action");
					return { ok: true };
				}),
			);

			expect(await captureExecute(app, ["log", "--json"])).toEqual({
				stdout: '{"ok":true}\n',
				stderr: "logger:setup\nlogger:action\n",
				exitCode: 0,
			});
		},
	);

	it.each(["json first", "json last"])(
		"renders another Extension's setup failure as JSON after its Context output (%s)",
		async (order) => {
			const logger = defineContext("logger").setup(({ stdout }) => {
				stdout("logger:setup");
				return stdout;
			});
			const failing = defineExtension("failing")
				.provide(logger())
				.use(logger)
				.setup(async ({ ctx }) => {
					await ctx.logger;
					throw new Error("setup failed");
				});
			const base = new Crust("app");
			const app = (
				order === "json first" ? base.extend(json(), failing) : base.extend(failing, json())
			).action(() => ({ ok: true }));

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: "",
				stderr: 'logger:setup\n{"message":"setup failed"}\n',
				exitCode: 1,
			});
		},
	);

	it("changes nothing without --json", async () => {
		const app = appReturning(() => {
			throw new Error("boom");
		});

		expect(await captureExecute(app, [])).toEqual({
			stdout: "working\n",
			stderr: "Error: boom\n",
			exitCode: 1,
		});
		expect(
			await captureExecute(
				appReturning(() => ({ id: 7 })),
				[],
			),
		).toEqual({
			stdout: "working\n",
			stderr: "",
			exitCode: 0,
		});
	});

	it("documents --json in a root help section that subcommands do not repeat", async () => {
		const app = new Crust("app")
			.extend(json(), help())
			.command("deploy", (cmd) => cmd.action(() => {}));

		expect((await captureExecute(app, ["--help"])).stdout).toContain("JSON output:");
		expect((await captureExecute(app, ["deploy", "--help"])).stdout).not.toContain("JSON output:");
	});

	it("prints nothing on stdout for an undefined result", async () => {
		const app = appReturning(() => undefined);

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: "working\n",
			exitCode: 0,
		});
	});

	it("renders a CrustError as its toJSON() on stderr instead of the default Error line", async () => {
		const app = new Crust("app")
			.extend(json())
			.args({ name: "target", type: "string", required: true })
			.action(() => {});

		const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

		expect(stdout).toBe("");
		expect(exitCode).toBe(2);
		const error = JSON.parse(stderr);
		expect(error).toMatchObject({ code: "VALIDATION" });
		expect(error.message).toContain("target");
	});

	it("renders any other Error as only its message, never reading other fields", async () => {
		const app = appReturning(() => {
			throw new DeployError("region unavailable");
		});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: 'working\n{"message":"region unavailable"}\n',
			exitCode: 1,
		});
	});

	it("adds an identifier-like string code, so an agent tells failures apart without the message", async () => {
		class NotFoundError extends Error {
			readonly code = "NOT_FOUND";
		}
		const app = appReturning(() => {
			throw new NotFoundError("No item 2");
		});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: 'working\n{"code":"NOT_FOUND","message":"No item 2"}\n',
			exitCode: 1,
		});
	});

	it.each([
		["a number", 404],
		["text that is not an identifier", "token abc123 expired"],
		["an empty string", ""],
	])("leaves out a code that is %s", async (_label, code) => {
		const app = appReturning(() => {
			throw Object.assign(new Error("failed"), { code });
		});

		expect(await captureExecute(app, ["--json"])).toMatchObject({
			stderr: 'working\n{"message":"failed"}\n',
		});
	});

	it("still prints the failure as JSON when reading its code throws", async () => {
		const app = appReturning(() => {
			throw Object.defineProperty(new Error("failed"), "code", {
				get() {
					throw new Error("no code for you");
				},
			});
		});

		expect(await captureExecute(app, ["--json"])).toMatchObject({
			stderr: 'working\n{"message":"failed"}\n',
		});
	});

	it("prints an unknown-command error through its own toJSON(), without the parent snapshot", async () => {
		const parent = await new Crust("app")
			.command("deploy", (cmd) => cmd.action(() => {}))
			.snapshot();
		const redacted = Object.assign(unknownCommand(parent, "secret-input"), {
			toJSON: () => ({
				code: "COMMAND_NOT_FOUND",
				message: "redacted",
				details: { parentCommand: parent },
			}),
		});
		const app = new Crust("app").extend(json()).action(() => {
			throw redacted;
		});

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(JSON.parse(stderr)).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: "redacted",
			details: {},
		});
	});

	it("prints an unknown-command error's details through their own toJSON()", async () => {
		const parent = await new Crust("app")
			.command("deploy", (cmd) => cmd.action(() => {}))
			.snapshot();
		// Details that redact their input when serialized, as `JSON.stringify(error)` honours.
		class RedactedDetails {
			readonly input = "secret-input";
			readonly available = ["deploy"];
			readonly commandPath = ["app"];
			readonly parentCommand = parent;
			// Asked with the key it is serialized under, as `JSON.stringify` asks.
			toJSON(key: string) {
				return {
					input: key === "details" ? "[redacted]" : this.input,
					available: this.available,
					parentCommand: this.parentCommand,
				};
			}
		}
		const error = new CrustError("COMMAND_NOT_FOUND", "Unknown command.", new RedactedDetails());
		const app = new Crust("app").extend(json()).action(() => {
			throw error;
		});

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(JSON.parse(stderr)).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: "Unknown command.",
			details: { input: "[redacted]", available: ["deploy"] },
		});

		// What the details' own `toJSON()` returns is printed as it is, whatever its type.
		const listed = new CrustError(
			"COMMAND_NOT_FOUND",
			"Unknown command.",
			Object.assign(new RedactedDetails(), { toJSON: () => ["item"] }),
		);
		const listing = new Crust("app").extend(json()).action(() => {
			throw listed;
		});
		expect(JSON.parse((await captureExecute(listing, ["--json"])).stderr)).toMatchObject({
			details: ["item"],
		});
	});

	it("leaves the parent snapshot out before anything reads it", async () => {
		const parent = await new Crust("app")
			.command("deploy", (cmd) => cmd.action(() => {}))
			.snapshot();
		// `JSON.stringify` would call this before a replacer could drop the key.
		const unreadable = Object.assign(Object.create(parent), {
			toJSON() {
				throw new Error("the snapshot was read");
			},
		});
		const error = unknownCommand(parent, "nope");
		const app = new Crust("app").extend(json()).action(() => {
			throw Object.assign(error, { details: { ...error.details, parentCommand: unreadable } });
		});

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(JSON.parse(stderr)).toMatchObject({
			code: "COMMAND_NOT_FOUND",
			details: { input: "nope", available: ["deploy"] },
		});
	});

	it("prints what JSON.stringify would print of an unknown-command error, minus the snapshot", async () => {
		const parent = await new Crust("app")
			.command("deploy", (cmd) => cmd.action(() => {}))
			.snapshot();
		const stderrOf = async (error: Error) => {
			const app = new Crust("app").extend(json()).action(() => {
				throw error;
			});
			return JSON.parse((await captureExecute(app, ["--json"])).stderr) as unknown;
		};

		// Details the error's own `toJSON()` hides stay hidden.
		const hidden = unknownCommand(parent, "nope");
		Object.assign(hidden, {
			toJSON: () =>
				Object.defineProperty({ code: hidden.code, message: hidden.message }, "details", {
					value: hidden.details,
					enumerable: false,
				}),
		});
		expect(await stderrOf(hidden)).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: 'Unknown command "nope".',
		});

		// A snapshot behind a getter is not read.
		const guarded = unknownCommand(parent, "nope");
		Object.defineProperty(guarded.details, "parentCommand", {
			enumerable: true,
			get() {
				throw new Error("the snapshot was read");
			},
		});
		expect(await stderrOf(guarded)).toMatchObject({ details: { input: "nope" } });

		// What the details' `toJSON()` returns is not asked for its own `toJSON()` again.
		const twice = new CrustError(
			"COMMAND_NOT_FOUND",
			"Unknown command.",
			Object.assign(unknownCommand(parent, "nope").details, {
				toJSON: () => ({ input: "once", toJSON: () => "twice" }),
			}),
		);
		expect(await stderrOf(twice)).toMatchObject({ details: { input: "once" } });

		// Each property left in is read through the details themselves: a proxy still answers,
		// and a getter still sees the whole object.
		const masked = new CrustError(
			"COMMAND_NOT_FOUND",
			"Unknown command.",
			Object.assign(unknownCommand(parent, "nope").details, {
				toJSON: () =>
					new Proxy(
						{
							input: "typed",
							parentCommand: parent,
							get root() {
								return this.parentCommand.meta.name;
							},
						},
						{
							get: (target, key) =>
								key === "input" ? "[hidden]" : target[key as keyof typeof target],
						},
					),
			}),
		);
		expect(await stderrOf(masked)).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: "Unknown command.",
			details: { input: "[hidden]", root: "app" },
		});
	});

	it("keeps an application error's own details, whatever its code and their keys", async () => {
		class LookupError extends Error {
			readonly code = "COMMAND_NOT_FOUND";
			readonly [jsonErrorDetails] = { parentCommand: "deploy" };
		}
		const app = appReturning(() => {
			throw new LookupError("no such command in the registry");
		});

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(JSON.parse(stderr.slice(stderr.indexOf("{")))).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: "no such command in the registry",
			details: { parentCommand: "deploy" },
		});
	});

	it("adds the details an Error opts into with jsonErrorDetails", async () => {
		class QuotaError extends Error {
			readonly [jsonErrorDetails] = { limit: 3 };
		}
		const app = appReturning(() => {
			throw new QuotaError("quota exceeded");
		});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: 'working\n{"message":"quota exceeded","details":{"limit":3}}\n',
			exitCode: 1,
		});
	});

	it("reads the details with one get, so a Proxy's get trap can supply them", async () => {
		const error = new Proxy(new Error("quota"), {
			get: (target, key) =>
				key === jsonErrorDetails ? { limit: 3 } : target[key as keyof typeof target],
		});
		const app = appReturning(() => {
			throw error;
		});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: 'working\n{"message":"quota","details":{"limit":3}}\n',
			exitCode: 1,
		});
	});

	it("renders a message-less Error by its name, as the text line does", async () => {
		class NotFound extends Error {
			override name = "NotFound";
		}
		const app = appReturning(() => {
			throw new NotFound();
		});

		expect(await captureExecute(app, ["--json"])).toMatchObject({
			stderr: 'working\n{"message":"NotFound"}\n',
		});
		expect(await captureExecute(app, [])).toMatchObject({ stderr: "Error: NotFound\n" });
	});

	it.each([
		["a string", "plain failure", '{"message":"plain failure"}'],
		["undefined", undefined, '{"message":"undefined"}'],
	])("renders a thrown %s with String()", async (_label, thrown, line) => {
		const app = appReturning(() => {
			throw thrown;
		});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: `working\n${line}\n`,
			exitCode: 1,
		});
	});

	it.each([
		["a BigInt", () => 1n],
		[
			"a cycle",
			() => {
				const value: Record<string, unknown> = {};
				value.self = value;
				return value;
			},
		],
		["a function", () => ({ run: () => {} })],
		["a class instance", () => new Date(0)],
		["-0", () => -0],
	])("fails with one error JSON line when the result is %s", async (_label, result) => {
		const app = appReturning(result);

		const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

		expect(exitCode).toBe(1);
		expect(stdout).toBe("");
		const lines = stderr.split("\n").slice(0, -1);
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe("working");
		expect(JSON.parse(lines[1]!).message).toMatch(/^--json: the command result is not JSON data/);

		const ran = await app.run([], { flags: { json: true } });
		expect(ran).toMatchObject({ status: "failed", stdout: "", stderr: "working\n" });
		expect(ran.status === "failed" && (ran.error as Error).message).toMatch(
			/^--json: the command result is not JSON data/,
		);
	});

	it("leaves out undefined object properties, as JSON.stringify does", async () => {
		const app = appReturning(() => ({ prompt: "enabled", editor: undefined }));

		expect(await captureExecute(app, ["--json"])).toMatchObject({
			stdout: '{"prompt":"enabled"}\n',
			exitCode: 0,
		});
	});

	it("names where a value that is not JSON data sits", async () => {
		const app = appReturning(() => ({ items: [{}, { createdAt: new Date(0) }] }));

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(JSON.parse(stderr.split("\n")[1]!).message).toBe(
			"--json: the command result is not JSON data (items[1].createdAt: Not a plain object).",
		);
	});

	// The serialization error fails the action, so postRun hooks see a failed outcome and a
	// throwing one cannot replace it.
	it.each(["json first", "other first"])(
		"renders the serialization error once beside another failing postRun (%s)",
		async (order) => {
			const other = defineExtension("other").postRun(() => {
				throw new Error("other");
			});
			const base = new Crust("app");
			const app = (
				order === "json first" ? base.extend(json(), other) : base.extend(other, json())
			).action(() => 1n);

			const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

			expect(stdout).toBe("");
			expect(exitCode).toBe(1);
			expect(JSON.parse(stderr).message).toMatch(/^--json: the command result is not JSON data/);
		},
	);

	it.each(["json first", "help first"])(
		"leaves --help output on stdout whatever the .extend() order (%s)",
		async (order) => {
			const base = new Crust("app");
			const app = (
				order === "json first" ? base.extend(json(), help()) : base.extend(help(), json())
			).action(() => ({ ok: true }));

			const { stdout, stderr, exitCode } = await captureExecute(app, ["--json", "--help"]);

			expect(stdout).toContain("--json");
			expect(stdout).not.toContain('{"ok":true}');
			expect(stderr).toBe("");
			expect(exitCode).toBe(0);
		},
	);

	it("renders a Context disposal failure after the result once, as JSON", async () => {
		const app = new Crust("app")
			.extend(json())
			.provide(disposeFails())
			.action(async ({ ctx }) => {
				await ctx.resource;
				return { ok: true };
			});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: '{"ok":true}\n',
			stderr: '{"message":"dispose"}\n',
			exitCode: 1,
		});
		expect(await app.run([], { flags: { json: true } })).toMatchObject({
			status: "failed",
			stdout: '{"ok":true}\n',
			stderr: "",
		});
	});

	it("keeps the action's error JSON and writes one cleanup line per failed disposal", async () => {
		const app = new Crust("app")
			.extend(json())
			.provide(disposeFails(), cacheFails())
			.action(async ({ ctx }) => {
				await ctx.resource;
				await ctx.cache;
				throw new Error("boom");
			});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: [
				'{"message":"boom"}',
				'{"type":"cleanup","error":{"message":"dispose"}}',
				'{"type":"cleanup","error":{"code":"PARSE","message":"cache close failed"}}',
				"",
			].join("\n"),
			exitCode: 1,
		});
	});

	it("renders a validation error as JSON for a word beyond a parent action's arguments", async () => {
		const app = new Crust("app")
			.extend(json())
			.command("deploy", (cmd) => cmd.action(() => {}))
			.args({ name: "target", type: "string" })
			.action(() => {});

		const { stderr, exitCode } = await captureExecute(app, ["prod", "nope", "--json"]);

		expect(JSON.parse(stderr)).toMatchObject({ code: "VALIDATION" });
		expect(exitCode).toBe(2);
	});

	it("renders an unknown command as JSON when routing fails before flags are bound", async () => {
		const app = new Crust("app").extend(json()).command("deploy", (cmd) => cmd.action(() => {}));

		const { stderr, exitCode } = await captureExecute(app, ["nope", "--json"]);

		expect(JSON.parse(stderr)).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: 'Unknown command "nope".',
			details: { input: "nope", available: ["deploy"], commandPath: ["app"] },
		});
		expect(exitCode).toBe(2);
	});

	it.each([
		["without --json", ["nope"]],
		["with --json after --", ["nope", "--", "--json"]],
	])("leaves an unknown command as text %s", async (_label, argv) => {
		const app = new Crust("app").extend(json()).command("deploy", (cmd) => cmd.action(() => {}));

		expect((await captureExecute(app, argv)).stderr).toBe('Error: Unknown command "nope".\n');
	});

	it.each([
		[["deploy", "--json", "--unknown"], { flag: "unknown", reason: "unknown-flag" }],
		[["deploy", "--json", "--region"], { flag: "region", reason: "missing-value" }],
	])("renders an argv syntax error in %j as JSON", async (argv, details) => {
		const app = new Crust("app")
			.extend(json())
			.command("deploy", (cmd) => cmd.flags({ region: { type: "string" } }).action(() => {}));

		const { stdout, stderr, exitCode } = await captureExecute(app, argv);

		expect(stdout).toBe("");
		expect(JSON.parse(stderr)).toEqual({ code: "PARSE", message: expect.any(String), details });
		expect(exitCode).toBe(2);
	});

	it.each([
		["without --json", ["deploy", "--unknown"]],
		["with --json after --", ["deploy", "--unknown", "--", "--json"]],
	])("leaves an argv syntax error as text %s", async (_label, argv) => {
		const app = new Crust("app").extend(json()).command("deploy", (cmd) => cmd.action(() => {}));

		expect((await captureExecute(app, argv)).stderr).toBe('Error: Unknown flag "--unknown"\n');
	});

	it("leaves an action's PARSE error as text when --json was a passthrough argument", async () => {
		const app = new Crust("app").extend(json()).command("exec", (cmd) =>
			cmd.args({ name: "words", type: "string", variadic: "passthrough" }).action(() => {
				throw new CrustError("PARSE", "bad input");
			}),
		);

		expect(await captureExecute(app, ["exec", "boom", "--json"])).toEqual({
			stdout: "",
			stderr: "Error: bad input\n",
			exitCode: 2,
		});
	});

	describe("commands with .output()", () => {
		it("prints only the JSON result, dropping stdout() text", async () => {
			const app = outputAppReturning(() => ({ id: 7 }));

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"id":7}\n',
				stderr: "",
				exitCode: 0,
			});
			expect(await app.run([], { flags: { json: true } })).toEqual({
				status: "completed",
				result: { id: 7 },
				exitCode: 0,
				stdout: '{"id":7}\n',
				stderr: "",
			});
		});

		it("changes nothing without --json", async () => {
			expect(
				await captureExecute(
					outputAppReturning(() => ({ id: 7 })),
					[],
				),
			).toEqual({ stdout: "table row 1\ntable row 2\n", stderr: "", exitCode: 0 });
		});

		it("writes held text to stderr, in order, for an undefined result", async () => {
			expect(
				await captureExecute(
					outputAppReturning(() => undefined),
					["--json"],
				),
			).toEqual({ stdout: "", stderr: "table row 1\ntable row 2\n", exitCode: 0 });
		});

		it("keeps held bytes as they were written", async () => {
			const app = new Crust("app")
				.extend(json())
				.output(anything)
				.action(({ stdout }) => {
					const reused = Buffer.from("a");
					stdout.write(reused);
					reused[0] = 0x62;
					stdout.write(reused);
				});
			// Sinks that decode each write at once, so only json()'s own held list is under test.
			const stderr: Array<string> = [];
			await app.execute({
				argv: ["--json"],
				io: {
					stdout: { write() {} },
					stderr: { write: (chunk) => void stderr.push(String(chunk)) },
				},
			});
			expect(stderr).toEqual(["a", "b"]);
		});

		it("writes held text to stderr before the error JSON", async () => {
			const app = outputAppReturning(() => {
				throw new Error("boom");
			});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: "",
				stderr: 'table row 1\ntable row 2\n{"message":"boom"}\n',
				exitCode: 1,
			});
		});

		it("writes held text to stderr before a serialization error", async () => {
			const { stdout, stderr, exitCode } = await captureExecute(
				outputAppReturning(() => 1n),
				["--json"],
			);

			expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
			const lines = stderr.split("\n").slice(0, -1);
			expect(lines.slice(0, 2)).toEqual(["table row 1", "table row 2"]);
			expect(JSON.parse(lines[2]!).message).toMatch(/^--json: the command result is not JSON data/);
		});

		it("keeps stderr() lines live while stdout() text is held", async () => {
			const log: Array<string> = [];
			const app = new Crust("app")
				.extend(json())
				.flags({ empty: { type: "boolean" } })
				.output(anything)
				.action(({ stdout, stderr, flags }) => {
					stdout("held");
					stderr("live");
					log.push("resumed");
					return flags.empty ? undefined : { ok: true };
				});
			const io = {
				stdout: { write: (chunk: string | Uint8Array) => void log.push(String(chunk).trimEnd()) },
				stderr: {
					write: (chunk: string | Uint8Array) => void log.push(`stderr:${String(chunk).trimEnd()}`),
				},
			};

			await app.execute({ argv: ["--json"], io });
			expect(log.splice(0)).toEqual(["stderr:live", "resumed", '{"ok":true}']);
			await app.execute({ argv: ["--json", "--empty"], io });
			expect(log).toEqual(["stderr:live", "resumed", "stderr:held"]);
		});

		it("streams NDJSON and drops held text once the result line has data", async () => {
			const app = new Crust("app")
				.extend(json())
				.output(anything)
				.action(async function* ({ stdout }) {
					stdout("working");
					yield 1;
					return { synced: 1 };
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"event","data":1}\n{"type":"result","data":{"synced":1}}\n',
				stderr: "",
				exitCode: 0,
			});
		});

		it("writes held text to stderr when a generator returns nothing", async () => {
			const app = new Crust("app")
				.extend(json())
				.output(anything)
				.action(async function* ({ stdout }) {
					stdout("working");
					yield 1;
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"event","data":1}\n{"type":"result"}\n',
				stderr: "working\n",
				exitCode: 0,
			});
		});

		it("writes held text to stderr when a run() invocation fails", async () => {
			const failure = new Error("boom");
			const app = outputAppReturning(() => {
				throw failure;
			});

			expect(await app.run([], { flags: { json: true } })).toEqual({
				status: "failed",
				error: failure,
				exitCode: 1,
				stdout: "",
				stderr: "table row 1\ntable row 2\n",
			});
		});

		it("writes held text to stderr after a failure another Extension prints", async () => {
			const claimer = defineExtension("claimer").onError(
				(_error, ctx) => () => ctx.stderr("claimed"),
			);
			const app = new Crust("app")
				.extend(json(), claimer)
				.output(anything)
				.action(({ stdout }) => {
					stdout("working");
					throw new Error("boom");
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: "",
				stderr: "claimed\nworking\n",
				exitCode: 1,
			});
		});

		it("writes held text to stderr when the action is cancelled", async () => {
			const controller = new AbortController();
			const app = new Crust("app")
				.extend(json())
				.output(anything)
				.action(({ stdout, signal }) => {
					stdout("working");
					controller.abort(new DOMException("Caller cancelled.", "AbortError"));
					signal.throwIfAborted();
				});

			expect(await executeWithSignal(app, ["--json"], controller.signal)).toEqual({
				stdout: [],
				stderr: ["working"],
				exitCode: 130,
			});
		});

		it.each(["json first", "json last"])(
			"writes held Context text to stderr when an earlier setup is cancelled (%s)",
			async (order) => {
				const controller = new AbortController();
				const logger = defineContext("logger").setup(({ stdout }) => {
					stdout("logger:setup");
					return stdout;
				});
				const cancelling = defineExtension("cancelling")
					.provide(logger())
					.use(logger)
					.setup(async ({ ctx, signal }) => {
						await ctx.logger;
						controller.abort(new DOMException("Caller cancelled.", "AbortError"));
						signal.throwIfAborted();
					});
				const base = new Crust("app");
				const app = (
					order === "json first" ? base.extend(json(), cancelling) : base.extend(cancelling, json())
				)
					.output(anything)
					.action(() => ({ ok: true }));

				expect(await executeWithSignal(app, ["--json"], controller.signal)).toEqual({
					stdout: [],
					stderr: ["logger:setup"],
					exitCode: 130,
				});
			},
		);

		it("discards late disposer text after a result, and writes it to stderr after a flush", async () => {
			const closing = defineContext("closing").setup(({ stdout }) => ({
				[Symbol.dispose]() {
					stdout("closed");
				},
			}));
			const app = new Crust("app")
				.extend(json())
				.provide(closing())
				.flags({ empty: { type: "boolean" } })
				.output(anything)
				.action(async ({ ctx, stdout, flags }) => {
					await ctx.closing;
					stdout("working");
					return flags.empty ? undefined : { ok: true };
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"ok":true}\n',
				stderr: "",
				exitCode: 0,
			});
			expect(await captureExecute(app, ["--json", "--empty"])).toEqual({
				stdout: "",
				stderr: "working\nclosed\n",
				exitCode: 0,
			});
		});
	});

	describe("generator actions", () => {
		it("streams each event as an NDJSON line, then one result line", async () => {
			const app = new Crust("app").extend(json()).action(async function* ({ stdout }) {
				stdout("working");
				yield { file: "a" };
				yield "b";
				return { synced: 2 };
			});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: [
					'{"type":"event","data":{"file":"a"}}',
					'{"type":"event","data":"b"}',
					'{"type":"result","data":{"synced":2}}',
					"",
				].join("\n"),
				stderr: "working\n",
				exitCode: 0,
			});
			expect(await captureExecute(app, [])).toEqual({
				stdout: "working\n",
				stderr: "",
				exitCode: 0,
			});
		});

		it("writes each event line as it is yielded", async () => {
			const log: Array<string> = [];
			const app = new Crust("app").extend(json()).action(async function* () {
				yield 1;
				log.push("resumed");
				return 2;
			});

			await app.execute({
				argv: ["--json"],
				io: {
					stdout: { write: (chunk) => void log.push(String(chunk).replace(/\n$/, "")) },
					stderr: { write: (chunk) => void log.push(`stderr:${String(chunk).replace(/\n$/, "")}`) },
				},
			});

			expect(log).toEqual(['{"type":"event","data":1}', "resumed", '{"type":"result","data":2}']);
		});

		it("still ends with one result line for zero events and an undefined result", async () => {
			const app = new Crust("app").extend(json()).action(async function* () {});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"result"}\n',
				stderr: "",
				exitCode: 0,
			});
		});

		it("ends a failed stream with one error line on stdout instead of stderr JSON", async () => {
			const app = new Crust("app").extend(json()).action(async function* () {
				yield 1;
				throw new CrustError("PARSE", "bad value");
			});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: [
					'{"type":"event","data":1}',
					'{"type":"error","error":{"code":"PARSE","message":"bad value"}}',
					"",
				].join("\n"),
				stderr: "",
				exitCode: 2,
			});
		});

		it.each([
			["a BigInt", 1n],
			["undefined", undefined],
		])(
			"fails with an error line and closes the generator when an event is %s",
			async (_label, event) => {
				let closed = false;
				const app = new Crust("app").extend(json()).action(async function* () {
					try {
						yield 1;
						yield event;
						return 2;
					} finally {
						closed = true;
					}
				});

				const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

				expect(exitCode).toBe(1);
				expect(stderr).toBe("");
				const lines = stdout.split("\n").slice(0, -1);
				expect(lines).toHaveLength(2);
				expect(lines[0]).toBe('{"type":"event","data":1}');
				expect(JSON.parse(lines[1]!)).toMatchObject({
					type: "error",
					error: { message: expect.stringMatching(/^--json: an event is not JSON data/) },
				});
				expect(closed).toBe(true);
			},
		);

		it("fails with an error line when the returned result is not JSON data", async () => {
			const app = new Crust("app").extend(json()).action(async function* () {
				yield 1;
				return 1n;
			});

			const { stdout, exitCode } = await captureExecute(app, ["--json"]);

			expect(exitCode).toBe(1);
			const lines = stdout.split("\n").slice(0, -1);
			expect(lines).toHaveLength(2);
			expect(JSON.parse(lines[1]!)).toMatchObject({
				type: "error",
				error: { message: expect.stringMatching(/^--json: the command result is not JSON data/) },
			});
		});

		// Stdout already ended with the result line, so a later failure must not add a second final line.
		it("renders a failure after the result line as error JSON on stderr", async () => {
			const app = new Crust("app")
				.extend(json())
				.provide(disposeFails())
				.action(async function* ({ ctx }) {
					await ctx.resource;
					yield "opened";
					return { ok: true };
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"event","data":"opened"}\n{"type":"result","data":{"ok":true}}\n',
				stderr: '{"message":"dispose"}\n',
				exitCode: 1,
			});
		});

		it("writes a disposal failure after a failed stream's error line as cleanup JSON on stderr", async () => {
			const app = new Crust("app")
				.extend(json())
				.provide(disposeFails())
				.action(async function* ({ ctx }) {
					await ctx.resource;
					yield 1;
					throw new CrustError("PARSE", "bad value");
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: [
					'{"type":"event","data":1}',
					'{"type":"error","error":{"code":"PARSE","message":"bad value"}}',
					"",
				].join("\n"),
				stderr: '{"type":"cleanup","error":{"message":"dispose"}}\n',
				exitCode: 1,
			});
		});

		it("keeps one final stdout line when cleanup fails while a cancellation after the result unwinds", async () => {
			const app = new Crust("app")
				.extend(
					json(),
					defineExtension("late-abort").postRun(() => {
						throw new DOMException("stop", "AbortError");
					}),
				)
				.provide(disposeFails(), cacheFails())
				.action(async function* ({ ctx }) {
					await ctx.resource;
					await ctx.cache;
					yield "opened";
					return { ok: true };
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"event","data":"opened"}\n{"type":"result","data":{"ok":true}}\n',
				stderr: [
					'{"type":"cleanup","error":{"message":"dispose"}}',
					'{"type":"cleanup","error":{"code":"PARSE","message":"cache close failed"}}',
					"",
				].join("\n"),
				exitCode: 130,
			});
		});

		it("renders a failure before the generator starts as stderr JSON", async () => {
			const app = new Crust("app")
				.extend(json())
				.args({ name: "target", type: "string", required: true })
				.action(async function* () {
					yield 1;
				});

			const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

			expect(stdout).toBe("");
			expect(exitCode).toBe(2);
			expect(JSON.parse(stderr)).toMatchObject({ code: "VALIDATION" });
		});

		it("captures the stream under run() and leaves failures to outcome.error", async () => {
			const failure = new Error("boom");
			const app = new Crust("app").extend(json()).action(async function* () {
				yield 1;
				throw failure;
			});

			expect(await app.run([], { flags: { json: true } })).toEqual({
				status: "failed",
				error: failure,
				exitCode: 1,
				events: [1],
				stdout: '{"type":"event","data":1}\n',
				stderr: "",
			});
		});
	});

	it("captures the result on stdout under run() and leaves failures to outcome.error", async () => {
		const ok = appReturning(() => [1, 2]);
		expect(await ok.run([], { flags: { json: true } })).toEqual({
			status: "completed",
			result: [1, 2],
			exitCode: 0,
			stdout: "[1,2]\n",
			stderr: "working\n",
		});

		const failure = new CrustError("PARSE", "bad value");
		const failing = appReturning(() => {
			throw failure;
		});
		expect(await failing.run([], { flags: { json: true } })).toEqual({
			status: "failed",
			error: failure,
			exitCode: 2,
			stdout: "",
			stderr: "working\n",
		});
	});
});
