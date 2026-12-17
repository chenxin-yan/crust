import { parseJsonValue } from "@crustjs/utils/json";
import type { StandardJSONSchema, StandardSchema, StandardTyped } from "@crustjs/utils/schema";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { defined, executeCrust, throughJson } from "../../tests/helpers.ts";
import {
	snapshot as snapshotApp,
	Crust,
	CrustError,
	declareResult,
	defineExtension,
} from "../index.ts";
import type { InvocationOutcome } from "../index.ts";
import { standardJsonSchema } from "../tooling.ts";
import { run } from "./run-invocation.ts";

const user = z.object({ id: z.number(), role: z.string().default("member") });

/** A Standard Schema without Standard JSON Schema support. */
const anything: StandardSchema = {
	"~standard": { version: 1, vendor: "crust-test", validate: (value) => ({ value }) },
};

/** A schema as untyped code can hand it over: `.result()` rejects these `validate` values at compile time. */
function malformedSchema(
	validate: false | { call: () => { value: number } } | (() => { value?: never; issues?: never }),
): StandardSchema {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a `validate` that is not a function, or whose result has neither `value` nor `issues`: the types reject each, and it must reach the run-time check
	return { "~standard": { version: 1, vendor: "crust-test", validate } } as StandardSchema;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a string typed as the number `.result()` declares, as an action's value that escapes its type
const notANumber: number = "1" as never;

describe("onResult", () => {
	it("runs in order on the validated result, choosing status and printer independently", async () => {
		const app = new Crust("cli")
			.extend(
				defineExtension("diagnostic").onResult((result, { stderr }) => {
					return typeof result === "number" ? () => stderr(`found ${result}`) : undefined;
				}),
				defineExtension("status").onResult(async (result, { exitCode, stdout }) => {
					if (result === 2) {
						exitCode(2);
						exitCode(3);
					}
					return () => stdout("default view");
				}),
				defineExtension("fallback").onResult((_, { exitCode, stderr }) => {
					exitCode(4);
					stderr("checked");
				}),
			)
			.command("text", (cmd) => cmd.action(() => "done"))
			.result(z.string().transform(Number))
			.action(() => "2");

		expect(await run(app, [])).toEqual({
			status: "completed",
			result: 2,
			exitCode: 3,
			stdout: "",
			stderr: "checked\nfound 2\n",
		});
		expect(await run(app, ["text"])).toMatchObject({
			exitCode: 4,
			stdout: "default view\n",
			stderr: "checked\n",
		});
	});

	it("keeps an explicit zero and a command printer ahead of the hook defaults", async () => {
		const app = new Crust("cli")
			.extend(
				defineExtension("policy").onResult((_, { exitCode, stderr }) => {
					exitCode(1);
					stderr("checked");
					return () => {
						throw new Error("unused printer");
					};
				}),
			)
			.action(({ exitCode }) => {
				exitCode(0);
				return "done";
			})
			.print((text) => text);

		expect(await run(app, [])).toMatchObject({
			exitCode: 0,
			stdout: "done\n",
			stderr: "checked\n",
		});
	});

	it("skips handled invocations, actionless leaves and invalid results", async () => {
		const app = new Crust("cli").extend(
			defineExtension("policy")
				.flags({ skip: { type: "boolean" } })
				.handle("skip", () => {})
				.onResult((_, { stderr }) => stderr("unexpected")),
		);
		const invalid = app.result(z.number().positive()).action(() => 0);
		expect(await run(app, [])).toMatchObject({ status: "completed", stderr: "" });
		expect(await run(invalid, [], { flags: { skip: true } })).toMatchObject({
			status: "handled",
			stderr: "",
		});
		expect(await run(invalid, [])).toMatchObject({
			status: "failed",
			error: { code: "OUTPUT" },
			stderr: "",
		});
	});

	it("fails the invocation if the hook sets an invalid code or its printer throws", async () => {
		const app = new Crust("cli").extend(
			defineExtension("policy").onResult((result, { exitCode }) => {
				if (typeof result === "number") {
					exitCode(result);
				}
				return () => {
					throw new Error("printer failed");
				};
			}),
		);
		const invalid = app.action(() => 1.5);
		const unprintable = app.action(() => {});
		expect(await run(invalid, [])).toMatchObject({
			status: "failed",
			error: expect.any(RangeError),
		});
		expect(await run(unprintable, [])).toMatchObject({
			status: "failed",
			error: { message: "printer failed" },
		});
	});
});

describe(".print()", () => {
	it("prints the validated result without changing it, including under run()", async () => {
		const app = new Crust("cli")
			.result(user)
			.action(() => ({ id: 1 }))
			.print(async ({ id, role }, { stdout }) => {
				stdout.write(`${id}: `);
				return role;
			});

		expect(await run(app, [])).toMatchObject({
			result: { id: 1, role: "member" },
			stdout: "1: member\n",
			stderr: "",
		});
	});

	it("routes printer writes through text renderers but gives result renderers priority", async () => {
		const render = defineExtension("render")
			.flags({ machine: { type: "boolean" } })
			.renderer(({ stdout, stderr, flags }) => ({
				text: (chunk) => stdout.write(String(chunk).toUpperCase()),
				diag: stderr.write,
				...(flags.machine && { result: (value: unknown) => stdout(JSON.stringify(value)) }),
			}));
		let prints = 0;
		const app = new Crust("cli")
			.extend(render)
			.action(async function* () {
				yield 1;
				return "done";
			})
			.print((value, { stdout }) => {
				prints++;
				stdout(value);
			});

		expect(await run(app, [])).toMatchObject({ events: [1], result: "done", stdout: "DONE\n" });
		expect(await run(app, [], { flags: { machine: true } })).toMatchObject({
			result: "done",
			stdout: '"done"\n',
		});
		expect(prints).toBe(1);
	});

	it("skips the printer on validation failure and propagates printer failures", async () => {
		const failure = new Error("printer failed");
		const base = new Crust("cli").result(z.number().positive());
		const fail = () => {
			throw failure;
		};
		expect(await run(base.action(() => 0).print(fail), [])).toMatchObject({
			status: "failed",
			error: { code: "OUTPUT" },
		});
		expect(await run(base.action(() => 1).print(fail), [])).toMatchObject({
			status: "failed",
			error: failure,
		});
	});
});

describe(".result()", () => {
	it("returns the result unvalidated and publishes the JSON Schema of a declaration", async () => {
		const jsonSchema = { type: "object" };
		const declared: StandardJSONSchema<{ id: number }> = {
			"~standard": {
				version: 1,
				vendor: "crust-test",
				jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
			},
		};
		const result = { id: 1 };
		const app = new Crust("cli").result(declared).action(() => result);

		const outcome = await run(app, []);

		expect(outcome).toMatchObject({ status: "completed" });
		expect(outcome.status === "completed" && outcome.result).toBe(result);
		const snapshot = await snapshotApp(app);
		expect(snapshot.outputSchema).toEqual(jsonSchema);
		expect(snapshot.output).toBe(true);
	});

	it("declareResult() returns the action's result unchecked and publishes the JSON Schema it was given", async () => {
		const jsonSchema = { type: "object", properties: { total: { type: "number" } } };
		const typed = new Crust("cli").result(declareResult<{ total: number }>()).action(() => ({
			total: 3,
		}));
		const published = new Crust("cli")
			.result(declareResult<{ total: number }>(jsonSchema))
			.action(() => ({ total: 3 }));

		expect(await run(typed, [])).toMatchObject({ status: "completed", result: { total: 3 } });
		expect((await snapshotApp(typed)).outputSchema).toBeUndefined();
		expect(await run(published, [])).toMatchObject({ status: "completed", result: { total: 3 } });
		expect((await snapshotApp(published)).outputSchema).toEqual(jsonSchema);
	});

	it("declareResult() converts only to draft 2020-12, the dialect of the schema it was given", () => {
		const jsonSchema = { type: "array", prefixItems: [{ type: "string" }] };
		const { jsonSchema: converters } = declareResult<[string]>(jsonSchema)["~standard"];

		expect(converters.input({ target: "draft-2020-12" })).toBe(jsonSchema);
		expect(converters.output({ target: "draft-2020-12" })).toBe(jsonSchema);
		expect(() => converters.input({ target: "draft-07" })).toThrow("draft-07");
		expect(() => converters.output({ target: "openapi-3.0" })).toThrow("openapi-3.0");
	});

	it("completes an actionless declaration with undefined", async () => {
		const declared: StandardTyped<number> = { "~standard": { version: 1, vendor: "crust-test" } };

		const outcome = await run(new Crust("cli").result(declared), []);

		expect(outcome).toMatchObject({ status: "completed", result: undefined });
	});

	it("fails with a TypeError for a validate that is present but not a function", async () => {
		const malformed = malformedSchema(false);

		const outcome = await run(
			new Crust("cli").result(malformed).action(() => 1),
			[],
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.status === "failed" && outcome.error).toBeInstanceOf(TypeError);
	});

	it("fails with a TypeError for a validate that is an object with a call method", async () => {
		const malformed = malformedSchema({ call: () => ({ value: 7 }) });

		const outcome = await run(
			new Crust("cli").result(malformed).action(() => 1),
			[],
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.status === "failed" && outcome.error).toBeInstanceOf(TypeError);
	});

	it("calls a validate that returns neither value nor issues", async () => {
		const malformed = malformedSchema(() => ({}));

		const outcome = await run(
			new Crust("cli").result(malformed).action(() => 1),
			[],
		);

		expect(outcome).toMatchObject({ status: "completed", result: undefined });
	});

	it("reads ~standard and validate once per run, and calls validate on ~standard", async () => {
		const reads = { standard: 0, validate: 0 };
		const receivers: Array<unknown> = [];
		const props = {
			version: 1 as const,
			vendor: "crust-test",
			get validate() {
				reads.validate++;
				return function (this: unknown, value: unknown) {
					receivers.push(this);
					return { value };
				};
			},
		};
		const counted: StandardSchema = {
			get "~standard"() {
				reads.standard++;
				return props;
			},
		};
		const app = new Crust("cli").result(counted).action(() => 1);
		const before = { ...reads };

		const outcome = await run(app, []);

		expect(outcome).toMatchObject({ status: "completed", result: 1 });
		expect({
			standard: reads.standard - before.standard,
			validate: reads.validate - before.validate,
		}).toEqual({ standard: 1, validate: 1 });
		expect(receivers).toEqual([props]);
	});

	it("fails with OUTPUT when the schema rejects the result", async () => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a string `id` where the schema declares a number, as an action's value that escapes its type
		const app = new Crust("cli").result(user).action(() => ({ id: "1" }) as never);

		const outcome = await run(app, []);

		expect(outcome.status).toBe("failed");
		const error = outcome.status === "failed" ? outcome.error : undefined;
		expect(error).toBeInstanceOf(CrustError);
		expect(error).toMatchObject({
			code: "OUTPUT",
			message: "Invalid command result:\n  - id: Invalid input: expected number, received string",
			details: {
				issues: [{ path: "id", message: "Invalid input: expected number, received string" }],
			},
		});
	});

	it("reports a rejected root value without a path", async () => {
		const app = new Crust("cli").result(z.number()).action(() => notANumber);

		const outcome = await run(app, []);

		expect(outcome).toMatchObject({
			status: "failed",
			error: {
				code: "OUTPUT",
				message: "Invalid command result:\n  - Invalid input: expected number, received string",
				details: { issues: [{ path: "" }] },
			},
		});
	});

	it("fails with OUTPUT when the schema fails with an empty issues list", async () => {
		const failing: StandardSchema = {
			"~standard": { version: 1, vendor: "crust-test", validate: () => ({ issues: [] }) },
		};
		const app = new Crust("cli").result(failing).action(() => 1);

		expect(await run(app, [])).toMatchObject({
			status: "failed",
			error: {
				code: "OUTPUT",
				message: "Invalid command result:\n  - Validation failed",
				details: { issues: [{ message: "Validation failed", path: "" }] },
			},
		});
	});

	it("exits 1 and renders the OUTPUT error under execute()", async () => {
		const app = new Crust("cli").result(z.number()).action(() => notANumber);

		const result = await executeCrust(app, []);

		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain("Invalid command result:");
	});

	it("passes the validated result or the OUTPUT failure to postRun", async () => {
		const outcomes: Array<InvocationOutcome> = [];
		const extension = defineExtension("observe").postRun(
			(_ctx, outcome) => void outcomes.push(outcome),
		);
		const app = new Crust("cli")
			.extend(extension)
			.command("ok", (cmd) => cmd.result(user).action(() => ({ id: 1 })))
			.command("bad", (cmd) => cmd.result(z.number()).action(() => notANumber));

		await run(app, ["ok"]);
		await run(app, ["bad"]);

		expect(outcomes[0]).toEqual({ status: "completed", result: { id: 1, role: "member" } });
		expect(outcomes[1]).toMatchObject({ status: "failed", error: { code: "OUTPUT" } });
	});

	it("validates an actionless command's undefined result", async () => {
		expect(await run(new Crust("cli").result(z.number().default(3)), [])).toMatchObject({
			status: "completed",
			result: 3,
		});
		expect(await run(new Crust("cli").result(z.number()), [])).toMatchObject({
			status: "failed",
			error: { code: "OUTPUT" },
		});
	});

	it("skips validation when a flag handler or noAction takes over", async () => {
		const stop = defineExtension("stop")
			.flags({ stop: { type: "boolean" } })
			.handle("stop", () => {});
		const fallback = defineExtension("fallback").noAction(() => {});

		const handled = await run(
			new Crust("cli")
				.extend(stop)
				.result(z.number())
				.action(() => notANumber),
			[],
			{ flags: { stop: true } },
		);
		const actionless = await run(new Crust("cli").extend(fallback).result(z.number()), []);

		expect(handled).toMatchObject({ status: "handled", by: "stop" });
		expect(actionless).toMatchObject({ status: "handled", by: "fallback" });
	});

	it("awaits a promise the schema outputs, as its result type declares", async () => {
		const app = new Crust("cli").result(z.promise(z.number())).action(async () => 3);

		expect(await run(app, [])).toMatchObject({ status: "completed", result: 3 });
	});

	it("leaves the builder it was called on unchanged", async () => {
		const base = new Crust("cli").action(() => "plain");
		base.result(z.string().transform((value) => value.length));

		expect(await run(base, [])).toMatchObject({ status: "completed", result: "plain" });
	});
});

describe("CommandSnapshot.outputSchema", () => {
	it("carries the output JSON Schema of the root and of subcommands", async () => {
		const app = new Crust("cli")
			.result(user)
			.action(() => ({ id: 1 }))
			.command("count", (cmd) => cmd.result(z.number()).action(() => 1));

		const snapshot = await snapshotApp(app);

		expect(snapshot.outputSchema).toEqual({
			$schema: "https://json-schema.org/draft/2020-12/schema",
			type: "object",
			properties: { id: { type: "number" }, role: { type: "string", default: "member" } },
			required: ["id", "role"],
			additionalProperties: false,
		});
		expect(defined(snapshot.subCommands.count, "the count command").outputSchema).toMatchObject({
			type: "number",
		});
		expect(throughJson(snapshot).outputSchema).toEqual(snapshot.outputSchema);
	});

	it("is plain JSON data, without the converter's non-enumerable keys", async () => {
		// Zod attaches a non-enumerable `~standard` to the JSON Schema it generates.
		const snapshot = await snapshotApp(new Crust("cli").result(user));

		expect(Object.getOwnPropertyNames(snapshot.outputSchema)).not.toContain("~standard");
		expect(() => parseJsonValue(snapshot.outputSchema)).not.toThrow();
	});

	it("reaches invocation snapshots, including pending subcommands", async () => {
		const seen: Array<unknown> = [];
		const app = new Crust("cli")
			.result(z.number())
			.action(({ command, rootCommand }) => {
				seen.push(
					command.outputSchema,
					defined(rootCommand.subCommands.count, "the count command").outputSchema,
				);
				return 1;
			})
			.command("count", (cmd) => cmd.result(z.string()).action(() => "1"));

		await run(app, []);

		expect(seen).toMatchObject([{ type: "number" }, { type: "string" }]);
	});

	it("is absent without .result() or when the schema cannot produce JSON Schema", async () => {
		const app = new Crust("cli")
			.action(() => {})
			.command("opaque", (cmd) => cmd.result(anything).action(() => 1))
			.command("transformed", (cmd) =>
				cmd.result(z.string().transform((value) => value.length)).action(() => "x"),
			);

		const snapshot = await snapshotApp(app);

		expect("outputSchema" in snapshot).toBe(false);
		expect(defined(snapshot.subCommands.opaque, "the opaque command").outputSchema).toBeUndefined();
		expect(
			defined(snapshot.subCommands.transformed, "the transformed command").outputSchema,
		).toBeUndefined();
	});
});

describe("CommandSnapshot.output", () => {
	it("is true for a command with .result(), even when the schema cannot produce JSON Schema", async () => {
		const app = new Crust("cli")
			.result(anything)
			.action(() => 1)
			.command("plain", (cmd) => cmd.action(() => 1));

		const snapshot = await snapshotApp(app);

		expect(snapshot.output).toBe(true);
		expect("outputSchema" in snapshot).toBe(false);
		expect("output" in defined(snapshot.subCommands.plain, "the plain command")).toBe(false);
		expect(throughJson(snapshot).output).toBe(true);
	});

	it("reaches routed and pending-child invocation snapshots", async () => {
		const seen: Array<unknown> = [];
		const app = new Crust("cli")
			.result(anything)
			.action(({ command, rootCommand }) => {
				seen.push(
					command.output,
					defined(rootCommand.subCommands.count, "the count command").output,
					defined(rootCommand.subCommands.plain, "the plain command").output,
				);
				return 1;
			})
			.command("count", (cmd) => cmd.result(anything).action(() => 1))
			.command("plain", (cmd) => cmd.action(() => 1));

		await run(app, []);

		expect(seen).toEqual([true, true, undefined]);
	});
});

describe("standardJsonSchema", () => {
	it("converts the input or output type to draft 2020-12 JSON Schema", () => {
		const schema = z.string().default("x");

		expect(standardJsonSchema(schema, "input")).toEqual({
			$schema: "https://json-schema.org/draft/2020-12/schema",
			type: "string",
			default: "x",
		});
		expect(standardJsonSchema(user, "output")).toMatchObject({ required: ["id", "role"] });
		expect(standardJsonSchema(user, "input")).toMatchObject({ required: ["id"] });
	});

	it("returns undefined when the converter is missing or throws", () => {
		const throwing: StandardSchema = {
			"~standard": {
				...anything["~standard"],
				// @ts-expect-error jsonSchema is not part of the StandardSchema type
				jsonSchema: {
					input: () => ({}),
					output: () => {
						throw new Error("unrepresentable");
					},
				},
			},
		};

		expect(standardJsonSchema(anything, "output")).toBeUndefined();
		expect(standardJsonSchema(throwing, "output")).toBeUndefined();
		expect(standardJsonSchema(throwing, "input")).toEqual({});
	});
});
