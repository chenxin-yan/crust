import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { StandardSchema } from "@crustjs/utils/schema";
import { describe, expect, it, vi } from "vite-plus/test";

import { help } from "../../src/extensions/help.ts";
import { json } from "../../src/extensions/json.ts";
import {
	execute,
	snapshot,
	run,
	defineCommand,
	CrustError,
	defineContext,
	defineExtension,
	errorDetails,
} from "../../src/index.ts";
import type { AnyCrust } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { defined } from "../support/helpers.ts";

/** The `message` of an error JSON line. */
function messageOf(line: string) {
	const error = parseJsonText(line);
	if (!isJsonObject(error) || typeof error.message !== "string") {
		throw new Error(`Expected an error JSON line: ${line}`);
	}
	return error.message;
}

class DeployError extends Error {
	override name = "DeployError";
	readonly region = "us-east-1";
}

function appReturning<Result>(result: () => Result) {
	return defineCommand("app")
		.extend(json())
		.action(({ stdout }) => {
			stdout("working");
			return result();
		});
}

/** A Standard Schema without Standard JSON Schema support: declaring it is what counts. */
const anything: StandardSchema = {
	"~standard": { version: 1, vendor: "crust-test", validate: (value) => ({ value }) },
};

/** Explicit writes are independent of the declared result. */
function outputAppReturning<Result>(result: () => Result) {
	return defineCommand("app")
		.extend(json())
		.result(anything)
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
		const exitCode = await execute(app, {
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
		const app = defineCommand("app")
			.extend(json())
			.action(({ stdout, stderr }) => {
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
				.setup(async ({ ctx }) => {
					await ctx.logger;
				});
			const base = defineCommand("app");
			const app = (
				order === "json first" ? base.extend(json(), early) : base.extend(early, json())
			).add(
				defineCommand("log")
					.use(logger)
					.action(async ({ ctx }) => {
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
			const base = defineCommand("app");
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
		const app = defineCommand("app")
			.extend(json(), help())
			.add(defineCommand("deploy").action(() => {}));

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
		const app = defineCommand("app")
			.extend(json())
			.args({ name: "target", type: "string", required: true })
			.action(() => {});

		const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

		expect(stdout).toBe("");
		expect(exitCode).toBe(2);
		expect(parseJsonText(stderr)).toMatchObject({
			code: "VALIDATION",
			message: expect.stringContaining("target"),
		});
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

	it("leaves out a code that is not an identifier", async () => {
		const app = appReturning(() => {
			throw Object.assign(new Error("failed"), { code: "token abc123 expired" });
		});

		expect(await captureExecute(app, ["--json"])).toMatchObject({
			stderr: 'working\n{"message":"failed"}\n',
		});
	});

	it("prints an unknown-command error's details through their own toJSON()", async () => {
		const parent = await snapshot(
			defineCommand("app").add(defineCommand("deploy").action(() => {})),
		);
		// Details that redact their input when serialized: Core hands them on as they were given.
		class RedactedDetails {
			readonly input = "secret-input";
			readonly available = ["deploy"];
			readonly commandPath = ["app"];
			readonly parentCommand = parent;
			toJSON() {
				return { input: "[redacted]", available: this.available };
			}
		}
		const error = new CrustError("COMMAND_NOT_FOUND", "Unknown command.", new RedactedDetails());
		const app = defineCommand("app")
			.extend(json())
			.action(() => {
				throw error;
			});

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(JSON.parse(stderr)).toEqual({
			code: "COMMAND_NOT_FOUND",
			message: "Unknown command.",
			details: { input: "[redacted]", available: ["deploy"] },
		});
	});

	it("keeps an application error's own details, whatever its code and their keys", async () => {
		class LookupError extends Error {
			readonly code = "COMMAND_NOT_FOUND";
			readonly [errorDetails] = { parentCommand: "deploy" };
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

	it("adds the details an Error opts into with errorDetails", async () => {
		class QuotaError extends Error {
			readonly [errorDetails] = { limit: 3 };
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
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a get trap forwards whatever key was asked for, which no type names
				key === errorDetails ? { limit: 3 } : target[key as keyof typeof target],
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
		["-0", () => -0],
	])("fails with one error JSON line when the result is %s", async (_label, result) => {
		const app = appReturning<bigint | number>(result);

		const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

		expect(exitCode).toBe(1);
		expect(stdout).toBe("");
		const lines = stderr.split("\n").slice(0, -1);
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe("working");
		expect(messageOf(defined(lines[1], "a second stderr line"))).toMatch(
			/^--json: the command result is not JSON data/,
		);

		const ran = await run(app, [], { flags: { json: true } });
		expect(ran).toMatchObject({ status: "failed", stdout: "", stderr: "working\n" });
		if (ran.status !== "failed" || !(ran.error instanceof Error)) {
			throw new Error(`Expected a failure with an Error, got ${ran.status}`);
		}
		expect(ran.error.message).toMatch(/^--json: the command result is not JSON data/);
	});

	it("names where a value that is not JSON data sits", async () => {
		const app = appReturning(() => ({ items: [{}, { createdAt: new Date(0) }] }));

		const { stderr } = await captureExecute(app, ["--json"]);

		expect(messageOf(defined(stderr.split("\n")[1], "a second stderr line"))).toBe(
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
			const base = defineCommand("app");
			const app = (
				order === "json first" ? base.extend(json(), other) : base.extend(other, json())
			).action(() => 1n);

			const { stdout, stderr, exitCode } = await captureExecute(app, ["--json"]);

			expect(stdout).toBe("");
			expect(exitCode).toBe(1);
			expect(messageOf(stderr)).toMatch(/^--json: the command result is not JSON data/);
		},
	);

	it.each(["json first", "help first"])(
		"leaves --help output on stdout whatever the .extend() order (%s)",
		async (order) => {
			const base = defineCommand("app");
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
		const app = defineCommand("app")
			.extend(json())
			.provide(disposeFails())
			.use(disposeFails)
			.action(async ({ ctx }) => {
				await ctx.resource;
				return { ok: true };
			});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: '{"ok":true}\n',
			stderr: '{"message":"dispose"}\n',
			exitCode: 1,
		});
		expect(await run(app, [], { flags: { json: true } })).toMatchObject({
			status: "failed",
			stdout: '{"ok":true}\n',
			stderr: "",
		});
	});

	it.each([
		["error", new Error("boom"), ['{"message":"boom"}'], 1],
		["cancellation", new DOMException("stop", "AbortError"), [], 130],
	])("writes one cleanup line per disposal failure after %s", async (_, error, lines, exitCode) => {
		const app = defineCommand("app")
			.extend(json())
			.provide(disposeFails(), cacheFails())
			.result(anything)
			.use(disposeFails, cacheFails)
			.action(async ({ ctx, stdout }) => {
				await ctx.resource;
				await ctx.cache;
				stdout.write("partial");
				throw error;
			});

		expect(await captureExecute(app, ["--json"])).toEqual({
			stdout: "",
			stderr: [
				"partial",
				...lines,
				'{"type":"cleanup","error":{"message":"dispose"}}',
				'{"type":"cleanup","error":{"code":"PARSE","message":"cache close failed"}}',
				"",
			].join("\n"),
			exitCode,
		});
	});

	it("renders a validation error as JSON for a word beyond a parent action's arguments", async () => {
		const app = defineCommand("app")
			.extend(json())
			.add(defineCommand("deploy").action(() => {}))
			.args({ name: "target", type: "string" })
			.action(() => {});

		const { stderr, exitCode } = await captureExecute(app, ["prod", "nope", "--json"]);

		expect(JSON.parse(stderr)).toMatchObject({ code: "VALIDATION" });
		expect(exitCode).toBe(2);
	});

	it("renders an unknown command as JSON when routing fails before flags are bound", async () => {
		const app = defineCommand("app")
			.extend(json())
			.add(defineCommand("deploy").action(() => {}));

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
		const app = defineCommand("app")
			.extend(json())
			.add(defineCommand("deploy").action(() => {}));

		expect((await captureExecute(app, argv)).stderr).toBe('Error: Unknown command "nope".\n');
	});

	it.each([
		[
			["deploy", "--json", "--unknown"],
			{ flag: "unknown", reason: "unknown-flag" },
			'Unknown flag "--unknown"',
		],
		[
			["deploy", "--json", "--region"],
			{ flag: "region", reason: "missing-value" },
			'Missing value for flag "--region"',
		],
	])("renders an argv syntax error in %j as JSON", async (argv, details, message) => {
		const app = defineCommand("app")
			.extend(json())
			.add(
				defineCommand("deploy")
					.flags({ region: { type: "string" } })
					.action(() => {}),
			);

		const { stdout, stderr, exitCode } = await captureExecute(app, argv);

		expect(stdout).toBe("");
		expect(JSON.parse(stderr)).toEqual({ code: "PARSE", message, details });
		expect(exitCode).toBe(2);
	});

	it.each([
		["without --json", ["deploy", "--unknown"]],
		["with --json after --", ["deploy", "--unknown", "--", "--json"]],
	])("leaves an argv syntax error as text %s", async (_label, argv) => {
		const app = defineCommand("app")
			.extend(json())
			.add(defineCommand("deploy").action(() => {}));

		expect((await captureExecute(app, argv)).stderr).toBe('Error: Unknown flag "--unknown"\n');
	});

	it("leaves an argv syntax error as text when --json is a passthrough argument", async () => {
		const app = defineCommand("app")
			.extend(json())
			.add(
				defineCommand("exec")
					.args({ name: "words", type: "string", variadic: "passthrough" })
					.action(() => {}),
			);

		expect(await captureExecute(app, ["exec", "--bogus", "tool", "--json"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown flag "--bogus"\n',
			exitCode: 2,
		});
	});

	it("leaves an action's PARSE error as text when --json was a passthrough argument", async () => {
		const app = defineCommand("app")
			.extend(json())
			.add(
				defineCommand("exec")
					.args({ name: "words", type: "string", variadic: "passthrough" })
					.action(() => {
						throw new CrustError("PARSE", "bad input");
					}),
			);

		expect(await captureExecute(app, ["exec", "boom", "--json"])).toEqual({
			stdout: "",
			stderr: "Error: bad input\n",
			exitCode: 2,
		});
	});

	describe("commands with .result()", () => {
		it("forwards explicit writes but never runs the printer under --json", async () => {
			const app = outputAppReturning(() => ({ id: 7 })).print(() => {
				throw new Error("must not format the result");
			});
			const expected = {
				stdout: '{"id":7}\n',
				stderr: "table row 1\ntable row 2\n",
				exitCode: 0,
			};
			expect(await captureExecute(app, ["--json"])).toEqual(expected);
			expect(await run(app, [], { flags: { json: true } })).toEqual({
				...expected,
				diagnostics: [],
				status: "completed",
				result: { id: 7 },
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

		it("writes text to stderr, in order, for an undefined result", async () => {
			expect(
				await captureExecute(
					outputAppReturning(() => undefined),
					["--json"],
				),
			).toEqual({ stdout: "", stderr: "table row 1\ntable row 2\n", exitCode: 0 });
		});

		it("writes text to stderr before the error JSON", async () => {
			const app = outputAppReturning(() => {
				throw new Error("boom");
			});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: "",
				stderr: 'table row 1\ntable row 2\n{"message":"boom"}\n',
				exitCode: 1,
			});
		});

		it("writes text to stderr before a serialization error", async () => {
			const { stdout, stderr, exitCode } = await captureExecute(
				outputAppReturning(() => 1n),
				["--json"],
			);

			expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
			const lines = stderr.split("\n").slice(0, -1);
			expect(lines.slice(0, 2)).toEqual(["table row 1", "table row 2"]);
			expect(messageOf(defined(lines[2], "a third stderr line"))).toMatch(
				/^--json: the command result is not JSON data/,
			);
		});

		it("forwards both streams live, in order, with or without a result", async () => {
			const log: Array<string> = [];
			const app = defineCommand("app")
				.extend(json())
				.flags({ empty: { type: "boolean" } })
				.result(anything)
				.action(({ stdout, stderr, flags }) => {
					stdout("first");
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

			await execute(app, { argv: ["--json"], io });
			expect(log.splice(0)).toEqual(["stderr:first", "stderr:live", "resumed", '{"ok":true}']);
			await execute(app, { argv: ["--json", "--empty"], io });
			expect(log).toEqual(["stderr:first", "stderr:live", "resumed"]);
		});

		it("ends text with a line break before the error JSON that follows it", async () => {
			const app = defineCommand("app")
				.extend(json())
				.result(anything)
				.action(({ stdout }) => {
					stdout.write("partial");
					stdout.write(new Uint8Array());
					throw new Error("failed");
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: "",
				stderr: 'partial\n{"message":"failed"}\n',
				exitCode: 1,
			});
		});

		it("starts result and error records on new lines after direct hook writes", async () => {
			const app = defineCommand("app").extend(
				json(),
				defineExtension("partial")
					.preRun(({ stdout }) => stdout.write("header"))
					.onError((_, { stderr }) => {
						stderr.write("footer");
					}),
			);
			expect(
				(
					await captureExecute(
						app.action(() => 42),
						["--json"],
					)
				).stdout,
			).toBe("header\n42\n");
			const failed = app.action(() => {
				throw new Error("failed");
			});
			expect((await captureExecute(failed, ["--json"])).stderr).toBe(
				'footer\n{"message":"failed"}\n',
			);
		});

		it("does not retry a failed result write through the printer", async () => {
			const print = vi.fn(() => "RESPONSE-BODY");
			const app = defineCommand("app")
				.extend(json())
				.result(anything)
				.action(() => ({ ok: true }))
				.print(print);
			const stderr: Array<string> = [];
			const previous = process.exitCode;
			try {
				await execute(app, {
					argv: ["--json"],
					io: {
						stdout: {
							write: () => {
								throw new Error("stdout closed");
							},
						},
						stderr: { write: (chunk) => void stderr.push(String(chunk)) },
					},
				});
			} finally {
				process.exitCode = previous;
			}

			expect(stderr.join("")).toContain("stdout closed");
			expect(print).not.toHaveBeenCalled();
		});

		it("streams NDJSON and forwards explicit text to stderr", async () => {
			const app = defineCommand("app")
				.extend(json())
				.result(anything)
				.action(async function* ({ stdout }) {
					stdout("working");
					yield 1;
					return { synced: 1 };
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"event","data":1}\n{"type":"result","data":{"synced":1}}\n',
				stderr: "working\n",
				exitCode: 0,
			});
		});

		it("writes text to stderr when a generator returns nothing", async () => {
			const app = defineCommand("app")
				.extend(json())
				.result(anything)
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

		it("writes text to stderr when a run() invocation fails", async () => {
			const failure = new Error("boom");
			const app = outputAppReturning(() => {
				throw failure;
			});

			expect(await run(app, [], { flags: { json: true } })).toEqual({
				diagnostics: [],
				status: "failed",
				error: failure,
				exitCode: 1,
				stdout: "",
				stderr: "table row 1\ntable row 2\n",
			});
		});

		it("prints the error JSON in place of a failure another Extension would print", async () => {
			const claimer = defineExtension("claimer").onError(
				(_error, ctx) => () => ctx.stderr("claimed"),
			);
			const app = defineCommand("app")
				.extend(json(), claimer)
				.result(anything)
				.action(({ stdout }) => {
					stdout("working");
					throw new Error("boom");
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: "",
				stderr: 'working\n{"message":"boom"}\n',
				exitCode: 1,
			});
		});

		it("writes text to stderr when the action is cancelled", async () => {
			const controller = new AbortController();
			const app = defineCommand("app")
				.extend(json())
				.result(anything)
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
			"writes Context text to stderr when an earlier setup is cancelled (%s)",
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
				const base = defineCommand("app");
				const app = (
					order === "json first" ? base.extend(json(), cancelling) : base.extend(cancelling, json())
				)
					.result(anything)
					.action(() => ({ ok: true }));

				expect(await executeWithSignal(app, ["--json"], controller.signal)).toEqual({
					stdout: [],
					stderr: ["logger:setup"],
					exitCode: 130,
				});
			},
		);

		it("forwards disposer text even after a result", async () => {
			const closing = defineContext("closing").setup(({ stdout }) => ({
				[Symbol.dispose]() {
					stdout("closed");
				},
			}));
			const app = defineCommand("app")
				.extend(json())
				.provide(closing())
				.flags({ empty: { type: "boolean" } })
				.result(anything)
				.use(closing)
				.action(async ({ ctx, stdout, flags }) => {
					await ctx.closing;
					stdout("working");
					return flags.empty ? undefined : { ok: true };
				});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"ok":true}\n',
				stderr: "working\nclosed\n",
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
			const app = defineCommand("app")
				.extend(json())
				.action(async function* ({ stdout }) {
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
			const app = defineCommand("app")
				.extend(json())
				.action(async function* () {
					yield 1;
					log.push("resumed");
					return 2;
				});

			await execute(app, {
				argv: ["--json"],
				io: {
					stdout: { write: (chunk) => void log.push(String(chunk).replace(/\n$/, "")) },
					stderr: { write: (chunk) => void log.push(`stderr:${String(chunk).replace(/\n$/, "")}`) },
				},
			});

			expect(log).toEqual(['{"type":"event","data":1}', "resumed", '{"type":"result","data":2}']);
		});

		it("still ends with one result line for zero events and an undefined result", async () => {
			const app = defineCommand("app")
				.extend(json())
				.action(async function* () {});

			expect(await captureExecute(app, ["--json"])).toEqual({
				stdout: '{"type":"result"}\n',
				stderr: "",
				exitCode: 0,
			});
		});

		it("ends a failed stream with one error line on stdout instead of stderr JSON", async () => {
			const app = defineCommand("app")
				.extend(json())
				.action(async function* () {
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
				const app = defineCommand("app")
					.extend(json())
					.action(async function* () {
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
				expect(JSON.parse(defined(lines[1], "a second stdout line"))).toMatchObject({
					type: "error",
					error: { message: expect.stringMatching(/^--json: an event is not JSON data/) },
				});
				expect(closed).toBe(true);
			},
		);

		it("fails with an error line when the returned result is not JSON data", async () => {
			const app = defineCommand("app")
				.extend(json())
				.action(async function* () {
					yield 1;
					return 1n;
				});

			const { stdout, exitCode } = await captureExecute(app, ["--json"]);

			expect(exitCode).toBe(1);
			const lines = stdout.split("\n").slice(0, -1);
			expect(lines).toHaveLength(2);
			expect(JSON.parse(defined(lines[1], "a second stdout line"))).toMatchObject({
				type: "error",
				error: { message: expect.stringMatching(/^--json: the command result is not JSON data/) },
			});
		});

		// Stdout already ended with the result line, so a later failure must not add a second final line.
		it("renders a failure after the result line as error JSON on stderr", async () => {
			const app = defineCommand("app")
				.extend(json())
				.provide(disposeFails())
				.use(disposeFails)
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
			const app = defineCommand("app")
				.extend(json())
				.provide(disposeFails())
				.use(disposeFails)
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
			const app = defineCommand("app")
				.extend(
					json(),
					defineExtension("late-abort").postRun(() => {
						throw new DOMException("stop", "AbortError");
					}),
				)
				.provide(disposeFails(), cacheFails())
				.use(disposeFails, cacheFails)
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
			const app = defineCommand("app")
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
			const app = defineCommand("app")
				.extend(json())
				.action(async function* () {
					yield 1;
					throw failure;
				});

			expect(await run(app, [], { flags: { json: true } })).toEqual({
				diagnostics: [],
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
		expect(await run(ok, [], { flags: { json: true } })).toEqual({
			diagnostics: [],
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
		expect(await run(failing, [], { flags: { json: true } })).toEqual({
			diagnostics: [],
			status: "failed",
			error: failure,
			exitCode: 2,
			stdout: "",
			stderr: "working\n",
		});
	});
});
