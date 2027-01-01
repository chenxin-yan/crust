import { getAmbientTerminalIO, getTerminalIO, withTerminalIO } from "@crustjs/utils/terminal";
import { describe, expect, it, vi } from "vite-plus/test";

import { run } from "../../src/command/run-invocation.ts";
import {
	snapshot,
	defineCommand,
	defineContext,
	defineDiagnostic,
	defineExtension,
} from "../../src/index.ts";
import type { AnyCrust } from "../../src/index.ts";

describe("captured run outcomes", () => {
	it("captures blank lines and the result without writing to the process", async () => {
		// Default output writes to fd 1/2, or through the process streams on Windows.
		const writeSync = vi.spyOn(process.getBuiltinModule("node:fs"), "writeSync");
		const streamWrites =
			process.platform === "win32"
				? [vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write")]
				: [];
		try {
			const result = await run(
				defineCommand("app").action(({ stdout, stderr }) => {
					stdout("one\ntwo");
					stdout("");
					stderr("diagnostic");
					return 42;
				}),
				[],
			);
			expect(result).toEqual({
				diagnostics: [],
				status: "completed",
				result: 42,
				exitCode: 0,
				stdout: "one\ntwo\n\n",
				stderr: "diagnostic\n",
			});
			expect(writeSync.mock.calls.filter(([fd]) => fd === 1 || fd === 2)).toEqual([]);
			for (const write of streamWrites) {
				expect(write).not.toHaveBeenCalled();
			}
		} finally {
			vi.restoreAllMocks();
		}
	});
	it.each([undefined, null, 0, "failure", { identity: true }])(
		"retains primitive and object failures: %o",
		async (error) => {
			const result = await run(
				defineCommand("app").action(({ stdout }) => {
					stdout("partial");
					throw error;
				}),
				[],
			);
			expect(result).toEqual({
				diagnostics: [],
				status: "failed",
				error,
				exitCode: 1,
				stdout: "partial\n",
				stderr: "",
			});
			expect(result.status === "failed" && result.error).toBe(error);
		},
	);
	it("keeps live stream methods bound to the invocation's callback snapshot", async () => {
		const seen: Array<string> = [];
		const app = defineCommand("app").action(({ stdout, stderr }) => {
			stdout("one");
			stderr("two");
		});
		const result = await run(
			app,
			[],
			{},
			{
				stdout(chunk) {
					this.stderr?.(chunk);
				},
				stderr(chunk) {
					if (this.stdout) {
						seen.push(String(chunk));
					}
				},
			},
		);
		expect(result).toMatchObject({ status: "completed", stdout: "one\n", stderr: "two\n" });
		expect(seen).toEqual(["one\n", "two\n"]);
	});
	it("records before forwarding a throwing sink", async () => {
		const error = new Error("sink");
		const result = await run(
			defineCommand("app").action(({ stdout }) => stdout("recorded")),
			[],
			{},
			{
				stdout() {
					throw error;
				},
			},
		);
		expect(result).toEqual({
			diagnostics: [],
			status: "failed",
			error,
			exitCode: 1,
			stdout: "recorded\n",
			stderr: "",
		});
	});
	it("validates before noAction handles the invocation, and captures hook output", async () => {
		const id = "handled";
		const app = defineCommand("app")
			.flags({ mode: { type: "string", required: true } })
			.extend(
				defineExtension(id).noAction((ctx) => {
					ctx.stdout("help");
				}),
			);
		const erased: AnyCrust = app;
		expect(await run(erased, [])).toMatchObject({
			status: "failed",
			error: { code: "VALIDATION", message: 'Missing required flag "--mode"' },
			exitCode: 2,
		});
		expect(await run(erased, [], { flags: { mode: "fast" } })).toEqual({
			diagnostics: [],
			status: "handled",
			by: id,
			exitCode: 0,
			stdout: "help\n",
			stderr: "",
		});
	});
});

it("captures preparation output/failure while snapshot still rejects", async () => {
	const error = { preparation: true };
	const app = defineCommand("app").extend(
		defineExtension("prepare").sections(() => {
			getAmbientTerminalIO()?.stderr("preparing");
			throw error;
		}),
	);
	expect(await run(app, [])).toEqual({
		diagnostics: [],
		status: "failed",
		error,
		exitCode: 1,
		stdout: "",
		stderr: "preparing\n",
	});
	await expect(snapshot(app)).rejects.toBe(error);
});

it("captures cleanup failure only after disposal, without presenting errors or changing exit status", async () => {
	const error = new Error("cleanup");
	const status = process.exitCode;
	let presented = false;
	const resource = defineContext("resource").setup(({ stderr }) => ({
		[Symbol.asyncDispose]: async () => {
			await Promise.resolve();
			stderr("disposed");
			throw error;
		},
	}));
	const app = defineCommand("app")
		.provide(resource())
		.extend(
			defineExtension("errors").onError(() => {
				presented = true;
			}),
		)
		.use(resource)
		.action(async ({ ctx, stdout }) => {
			await ctx.resource;
			stdout("action");
			return 1;
		});
	const outcome = await run(app, []);
	expect(outcome).toEqual({
		diagnostics: [],
		status: "failed",
		error,
		exitCode: 1,
		stdout: "action\n",
		stderr: "disposed\n",
	});
	expect(presented).toBe(false);
	expect(process.exitCode).toBe(status);
});

it("captures cancellation and postRun diagnostics with original error identity", async () => {
	const error = new DOMException("cancelled", "AbortError");
	const cancelled = defineDiagnostic("CANCELLED", (message: string) => ({
		level: "notice",
		message,
	}));
	const app = defineCommand("app")
		.extend(
			defineExtension("post").postRun(({ report }, outcome) => {
				report(cancelled(outcome.status));
				throw "secondary";
			}),
		)
		.action(({ stdout }) => {
			stdout("partial");
			throw error;
		});
	const outcome = await run(app, []);
	expect(outcome).toEqual({
		diagnostics: [cancelled("failed")],
		status: "failed",
		error,
		exitCode: 130,
		stdout: "partial\n",
		stderr: "failed\n",
	});
	expect(outcome.status === "failed" && outcome.error).toBe(error);
});

it("isolates nested and concurrent invocation terminal bridges", async () => {
	const inner = defineCommand("inner").action(async () => {
		await Promise.resolve();
		getAmbientTerminalIO()?.stderr("inner");
	});
	const outer = defineCommand("outer").action(async ({ stdout }) => {
		getAmbientTerminalIO()?.stderr("before");
		const result = await run(inner, []);
		expect(result.status).toBe("completed");
		stdout(result.stderr);
		getAmbientTerminalIO()?.stderr("after");
	});
	const [a, b] = await Promise.all([run(outer, []), run(inner, [])]);
	expect(a).toEqual({
		diagnostics: [],
		status: "completed",
		result: undefined,
		exitCode: 0,
		stdout: "inner\n\n",
		stderr: "before\nafter\n",
	});
	expect(b).toEqual({
		diagnostics: [],
		status: "completed",
		result: undefined,
		exitCode: 0,
		stdout: "",
		stderr: "inner\n",
	});
	expect(getAmbientTerminalIO()).toBeUndefined();
});

it("preserves explicit terminal streams without claiming to capture their writes", async () => {
	const writes: Array<string> = [];
	const app = defineCommand("app").action(({ stdout }) => {
		getTerminalIO()?.output?.write("explicit");
		stdout("captured");
	});
	const outcome = await withTerminalIO(
		{
			output: {
				write(text) {
					writes.push(text);
				},
			},
		},
		() => run(app, []),
	);
	expect(outcome.status).toBe("completed");
	expect(outcome.stdout).toBe("captured\n");
	expect(outcome.stderr).toBe("");
	expect(writes).toEqual(["explicit"]);
});

it("resolves conditional inline providers once for the action and postRun", async () => {
	for (const selected of [true, false]) {
		let setups = 0;
		const expected = selected ? "child" : "root";
		const observed: Array<string> = [];
		const db = defineContext("db").setup((_, value: string) => {
			setups++;
			return value;
		});
		const hook = defineExtension("demand")
			.use(db)
			.postRun(async ({ ctx }) => {
				observed.push(await ctx.db);
			});
		const app = defineCommand("app")
			.provide(db("root"))
			.extend(hook)
			.add(
				defineCommand("child")
					.use(db)
					.defer((c) => (selected ? c.provide(db("child")) : c).action(({ ctx }) => ctx.db)),
			);
		expect(setups).toBe(0);
		expect(await run(app, ["child"])).toMatchObject({ status: "completed", result: expected });
		expect(observed).toEqual([expected]);
		expect(setups).toBe(1);
	}
});

it("ignores enumerable symbol properties without reading them", async () => {
	let read = false;
	const input = Object.defineProperty({}, Symbol("ignored"), {
		enumerable: true,
		get() {
			read = true;
			throw new Error("symbol property was read");
		},
	});
	expect(
		await run(
			defineCommand("app").action(() => "ok"),
			[],
			input,
		),
	).toMatchObject({
		status: "completed",
		result: "ok",
	});
	expect(read).toBe(false);
});

it("accepts args and flags sections and treats undefined unknown keys as omitted", async () => {
	const app = defineCommand("app")
		.args({ name: "file", type: "string", required: true })
		.flags({ mode: { type: "string", required: true } })
		.action(({ args, flags }) => ({ args, flags }));
	const input = {
		args: { file: "file.txt", unknown: undefined },
		flags: { mode: "safe", unknown: undefined },
		unknown: undefined,
	};
	expect(await run(app, [], input)).toEqual({
		diagnostics: [],
		status: "completed",
		result: { args: { file: "file.txt" }, flags: { mode: "safe" } },
		exitCode: 0,
		stdout: "",
		stderr: "",
	});
});
