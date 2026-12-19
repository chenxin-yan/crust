import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { lineSink, unwrap } from "../../tests/helpers.ts";
import { defineExtension } from "../api/extension.ts";
import type { Extension } from "../api/extension.ts";
import { Crust, defineCommand } from "./crust.ts";
import { execute as executeApp } from "./execute-invocation.ts";
import { bindInput } from "./input-binding.ts";
import { snapshot } from "./invocation.ts";
import { run, at } from "./run-invocation.ts";
import type { RunOutcome } from "./typed-run.ts";

// A command whose type is not statically known may be an async generator action.
type OpenEvents = ReadonlyArray<unknown> | undefined;
interface StructuredRunCapture {
	args: { name: string; count: number; files: Array<string> };
	flags: {
		fetch: boolean | undefined;
		tag: Array<string> | undefined;
		config: unknown;
		offset: number | undefined;
	};
}
describe("typed programmatic invocation", () => {
	it("runs statically known Extension commands, aliases, flags, and typed results", async () => {
		const tools = defineExtension("tools")
			.globalFlags({ trace: { type: "boolean" } })
			.flags({ version: { type: "boolean" } })
			.add(
				defineCommand("inspect", { aliases: ["scan"] }, (command) =>
					command.action(() => ({ kind: "extension" as const })),
				),
			);
		const local = defineCommand("local", (command) => command.action(() => {}));
		const app = new Crust("cli").extend(tools).add(local);

		const pending = run(app, ["scan"], { flags: { trace: true } });
		type _result = Expect<Equal<typeof pending, Promise<RunOutcome<{ kind: "extension" }>>>>;
		expect(await pending).toMatchObject({ status: "completed", result: { kind: "extension" } });
	});

	it("keeps literal command results beside a widened Extension in one call", async () => {
		const lit = defineExtension("lit").add(
			defineCommand("inspect", (command) => command.action(() => ({ kind: "lit" as const }))),
		);
		const widened: Extension = defineExtension("dyn").add(
			defineCommand("generated", (command) => command.action(() => {})),
		);
		const app = new Crust("cli").extend(lit, widened);

		const pending = run(app, ["inspect"], {});
		type _result = Expect<Equal<typeof pending, Promise<RunOutcome<{ kind: "lit" }>>>>;
		expect(await pending).toMatchObject({ status: "completed", result: { kind: "lit" } });
	});

	it("keeps nested paths precise when a later Extension opens the root", async () => {
		const nested = defineExtension("nested").add(
			defineCommand("bar", (command) =>
				command.command("sub", (sub) => sub.action(() => "sub-s" as const)),
			),
		);
		const widened: Extension = defineExtension("dyn").add(
			defineCommand("generated", (command) => command.action(() => {})),
		);
		const trace = defineExtension("trace").globalFlags({
			trace: { type: "boolean" },
		});
		const app = new Crust("cli").extend(nested).extend(widened);

		const sub = run(app, ["bar", "sub"]);
		type _sub = Expect<Equal<typeof sub, Promise<RunOutcome<"sub-s">>>>;
		expect(await sub).toMatchObject({ status: "completed", result: "sub-s" });
		const handle = at(app, ["bar", "sub"]).run();
		type _handle = Expect<Equal<typeof handle, Promise<RunOutcome<"sub-s">>>>;
		expect(await handle).toMatchObject({ status: "completed", result: "sub-s" });
		const traced = run(app.extend(trace), ["bar", "sub"], { flags: { trace: true } });
		type _traced = Expect<Equal<typeof traced, Promise<RunOutcome<"sub-s">>>>;
		expect(await traced).toMatchObject({ status: "completed", result: "sub-s" });
		const missing = run(app, ["anything", "nested"]);
		type _missing = Expect<Equal<typeof missing, Promise<RunOutcome<unknown, OpenEvents>>>>;
		expect(await missing).toMatchObject({
			status: "failed",
			error: { code: "COMMAND_NOT_FOUND" },
		});
	});

	it("surfaces delayed Extension recipe failures only when the command is used", async () => {
		const app = new Crust("cli").extend(
			defineExtension("failure").add(
				defineCommand("child", () => {
					throw new Error("recipe failed");
				}),
			),
		);
		// Listing a missing command reads only the child's static metadata.
		expect(await run(app, [])).toMatchObject({
			status: "failed",
			error: { code: "VALIDATION", message: "Missing command. Available: child" },
		});
		await expect(unwrap(run(app, ["child"]))).rejects.toThrow("recipe failed");
		await expect(snapshot(app)).rejects.toThrow("recipe failed");
	});

	it("binds structured input directly against the selected command", async () => {
		let received: StructuredRunCapture | undefined;
		const remoteAdd = defineCommand("remote-add", (command) =>
			command
				.args(
					{ name: "name", type: "string", required: true },
					{ name: "count", type: "number", required: true },
					{ name: "files", type: "string", variadic: true },
				)
				.flags({
					fetch: { type: "boolean" },
					tag: { type: "string", multiple: true },
					config: { type: "json" },
					offset: { type: "number" },
				})
				.action(({ args, flags }) => {
					received = { args, flags };
				}),
		);
		const app = new Crust("git").add(remoteAdd).extend(
			defineExtension("argv").preRun((ctx) => {
				expect(ctx.argv).toEqual(["remote-add"]);
			}),
		);

		await unwrap(
			run(app, ["remote-add"], {
				args: { name: "origin", count: 2, files: ["a.ts", "b.ts"] },
				flags: { fetch: true, tag: ["one", "-two"], config: { force: true }, offset: -3 },
			}),
		);

		expect(received).toEqual({
			args: { name: "origin", count: 2, files: ["a.ts", "b.ts"] },
			flags: { fetch: true, tag: ["one", "-two"], config: { force: true }, offset: -3 },
		});
	});

	describe("flag env bindings", () => {
		afterEach(() => vi.unstubAllEnvs());

		const app = new Crust("cli")
			.flags({
				token: { type: "string", env: "CRUST_TEST_TOKEN", required: true },
				port: { type: "number", env: "CRUST_TEST_PORT", default: 1 },
			})
			.action(({ flags }) => flags);

		it("fill omitted flags from process.env, after supplied values and before defaults", async () => {
			vi.stubEnv("CRUST_TEST_TOKEN", "s3cret");
			vi.stubEnv("CRUST_TEST_PORT", undefined);
			// `token` is optional in typed input: its variable may supply it.
			expect(await run(app, [], {})).toMatchObject({
				status: "completed",
				result: { token: "s3cret", port: 1 },
			});
			expect(await run(app, [], { flags: { token: "given" } })).toMatchObject({
				result: { token: "given" },
			});
			vi.stubEnv("CRUST_TEST_PORT", "many");
			await expect(unwrap(run(app, [], {}))).rejects.toThrow(
				"Expected a number for --port (from $CRUST_TEST_PORT).",
			);
			vi.stubEnv("CRUST_TEST_TOKEN", undefined);
			vi.stubEnv("CRUST_TEST_PORT", undefined);
			await expect(unwrap(run(app, [], { flags: { port: 2 } }))).rejects.toThrow(
				'Missing required flag "--token"',
			);
		});

		it("let execute() read process.env", async () => {
			vi.stubEnv("CRUST_TEST_TOKEN", "from-shell");
			const echo = new Crust("cli")
				.flags({ token: { type: "string", env: "CRUST_TEST_TOKEN", required: true } })
				.action(({ flags, stdout }) => stdout(flags.token));
			const output: Array<string> = [];
			const io = { stdout: lineSink(output), stderr: lineSink(output) };
			const exitCode = process.exitCode;
			try {
				expect(await executeApp(echo, { argv: [], io })).toBe(0);
				vi.stubEnv("CRUST_TEST_TOKEN", undefined);
				expect(await executeApp(echo, { argv: [], io })).toBe(2);
			} finally {
				process.exitCode = exitCode;
			}
			expect(output[0]).toBe("from-shell");
			expect(output.join("\n")).toContain('Missing required flag "--token"');
		});
	});

	it("rejects unknown structured arguments and flags", async () => {
		const app = new Crust("cli").args({ name: "source", type: "string" }).action(() => {});

		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		await expect(unwrap(run(app, [], { args: { bogus: "x" } }))).rejects.toMatchObject({
			code: "PARSE",
			details: { reason: "unknown-argument", argument: "bogus" },
		});
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		await expect(unwrap(run(app, [], { flags: { toString: true } }))).rejects.toMatchObject({
			code: "PARSE",
			details: { reason: "unknown-flag", flag: "toString" },
		});
	});

	it("throws COMMAND_NOT_FOUND for path elements the router cannot consume", async () => {
		const app = new Crust("cli")
			.args({ name: "source", type: "string" })
			.action(() => {})
			.add(
				defineCommand("visible", (command) => command.action(() => {})),
				defineCommand("internal", { hidden: true }, (command) => command.action(() => {})),
			);

		// @ts-expect-error -- deliberately exercise an unknown command path.
		await expect(unwrap(run(app, ["missing"]))).rejects.toMatchObject({
			code: "COMMAND_NOT_FOUND",
			details: { input: "missing", available: ["visible"] },
		});
	});

	it("rejects a path with a hole instead of running the root action", async () => {
		let ran = false;
		const app = new Crust("cli")
			.action(() => {
				ran = true;
			})
			.add(defineCommand("visible", (command) => command.action(() => {})));
		// A JavaScript caller can pass a sparse array; a hole is no command name.
		const sparse: Array<string> = [];
		sparse.length = 1;
		// @ts-expect-error -- deliberately exercise an untyped path.
		const outcome = await run(app, sparse);
		expect(outcome).toMatchObject({ status: "failed", error: { code: "COMMAND_NOT_FOUND" } });
		expect(ran).toBe(false);
	});
});

function taskRunner() {
	const received: Array<unknown> = [];
	const sources: Array<unknown> = [];
	const binder = defineExtension("dd-binder")
		.globalFlags({ bind: { type: "boolean" } })
		.preRun((ctx) => {
			if (ctx.flags.bind) {
				bindInput(ctx, { args: { extra: ["--bound"] } });
			}
			sources.push({ ...ctx.input.sources.args });
		});
	const app = new Crust("mono").extend(binder).add(
		defineCommand("run", (command) =>
			command
				.args(
					{ name: "task", type: "string", required: true },
					{ name: "pkgs", type: "string", variadic: true },
					{ name: "extra", type: "string", variadic: "afterDoubleDash" },
				)
				.action(({ args }) => {
					type _extra = Expect<Equal<typeof args.extra, Array<string> | undefined>>;
					received.push(args);
				}),
		),
	);
	return { app, received, sources };
}

describe('variadic: "afterDoubleDash" arguments', () => {
	it("splits `run <task> [pkgs...] -- <extra...>` on argv", async () => {
		const { app, received } = taskRunner();
		const stderr: Array<string> = [];
		const io = { stdout: { write() {} }, stderr: lineSink(stderr) };
		expect(
			await executeApp(app, { argv: ["run", "build", "core", "--", "--watch", "src"], io }),
		).toBe(0);
		expect(await executeApp(app, { argv: ["run", "--", "build"], io })).toBe(2);
		expect(stderr.join("\n")).toContain('Missing required argument "<task>"');
		expect(received).toEqual([{ task: "build", pkgs: ["core"], extra: ["--watch", "src"] }]);
	});

	it("distinguishes omission from an empty tail and keeps a bare -- over bindInput", async () => {
		const { app, received, sources } = taskRunner();
		expect(await executeApp(app, { argv: ["run", "build"] })).toBe(0);
		expect(await executeApp(app, { argv: ["run", "build", "--bind", "--"] })).toBe(0);
		await unwrap(run(app, ["run"], { args: { task: "build" } }));
		await unwrap(run(app, ["run"], { args: { task: "build", extra: [] } }));
		expect(received).toStrictEqual([
			{ task: "build", pkgs: [], extra: undefined },
			{ task: "build", pkgs: [], extra: [] },
			{ task: "build", pkgs: [], extra: undefined },
			{ task: "build", pkgs: [], extra: [] },
		]);
		expect(sources).toStrictEqual([
			{ task: "argv" },
			{ task: "argv", extra: "argv" },
			{ task: "run" },
			{ task: "run", extra: "run" },
		]);
	});

	it("takes it by name from run() and bindInput, with earlier arguments omitted", async () => {
		const { app, received } = taskRunner();
		expect(await run(app, ["run"], { args: { task: "build", extra: ["--watch"] } })).toMatchObject({
			status: "completed",
		});
		expect(
			await executeApp(app, { argv: ["run", "build", "--bind"], io: { stdout: { write() {} } } }),
		).toBe(0);
		expect(received).toEqual([
			{ task: "build", pkgs: [], extra: ["--watch"] },
			{ task: "build", pkgs: [], extra: ["--bound"] },
		]);
	});
});
