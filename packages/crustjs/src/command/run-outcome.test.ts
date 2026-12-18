import { getAmbientTerminalIO, getTerminalIO, withTerminalIO } from "@crustjs/utils/terminal";
import { describe, expect, it, vi } from "vite-plus/test";

import { snapshot, Crust, defineContext, defineExtension } from "../index.ts";
import type { AnyCrust } from "../index.ts";
import { run } from "./run-invocation.ts";

describe("captured run outcomes", () => {
	it("captures quietly, preserving callback payloads and result", async () => {
		// Default output writes to fd 1/2, or through the process streams on Windows.
		const writeSync = vi.spyOn(process.getBuiltinModule("node:fs"), "writeSync");
		const streamWrites =
			process.platform === "win32"
				? [vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write")]
				: [];
		try {
			const result = await run(
				new Crust("app").action(({ stdout, stderr }) => {
					stdout("one\ntwo");
					stdout("");
					stderr("diagnostic");
					return 42;
				}),
				[],
			);
			expect(result).toEqual({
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
				new Crust("app").action(({ stdout }) => {
					stdout("partial");
					throw error;
				}),
				[],
			);
			expect(result).toEqual({
				status: "failed",
				error,
				exitCode: 1,
				stdout: "partial\n",
				stderr: "",
			});
			if (result.status !== "failed") {
				throw new Error(`Expected a failed run, got ${result.status}`);
			}
			expect(result.error).toBe(error);
		},
	);
	it("records before forwarding a throwing sink", async () => {
		const error = new Error("sink");
		const result = await run(
			new Crust("app").action(({ stdout }) => stdout("recorded")),
			[],
			{},
			{
				stdout() {
					throw error;
				},
			},
		);
		expect(result).toEqual({
			status: "failed",
			error,
			exitCode: 1,
			stdout: "recorded\n",
			stderr: "",
		});
	});
	it("validates before noAction handles the invocation, and captures hook output", async () => {
		const id = "handled";
		const app = new Crust("app").flags({ mode: { type: "string", required: true } }).extend(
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
	const app = new Crust("app").extend(
		defineExtension("prepare").sections(() => {
			getAmbientTerminalIO()?.stderr("preparing");
			throw error;
		}),
	);
	expect(await run(app, [])).toEqual({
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
	const app = new Crust("app")
		.provide(resource())
		.extend(
			defineExtension("errors").onError(() => {
				presented = true;
			}),
		)
		.action(async ({ ctx, stdout }) => {
			await ctx.resource;
			stdout("action");
			return 1;
		});
	const outcome = await run(app, []);
	expect(outcome).toEqual({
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
	const app = new Crust("app")
		.extend(
			defineExtension("post").postRun(({ stderr }, outcome) => {
				stderr(outcome.status);
				throw "secondary";
			}),
		)
		.action(({ stdout }) => {
			stdout("partial");
			throw error;
		});
	expect(await run(app, [])).toEqual({
		status: "failed",
		error,
		exitCode: 130,
		stdout: "partial\n",
		stderr: "failed\n",
	});
});

it("isolates nested and concurrent invocation terminal bridges", async () => {
	const inner = new Crust("inner").action(async () => {
		await Promise.resolve();
		getAmbientTerminalIO()?.stderr("inner");
	});
	const outer = new Crust("outer").action(async ({ stdout }) => {
		getAmbientTerminalIO()?.stderr("before");
		const result = await run(inner, []);
		expect(result.status).toBe("completed");
		stdout(result.stderr);
		getAmbientTerminalIO()?.stderr("after");
	});
	const [a, b] = await Promise.all([run(outer, []), run(inner, [])]);
	expect(a).toEqual({
		status: "completed",
		result: undefined,
		exitCode: 0,
		stdout: "inner\n\n",
		stderr: "before\nafter\n",
	});
	expect(b).toEqual({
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
	const app = new Crust("app").action(({ stdout }) => {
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
		const db = defineContext("db").setup(() => {
			setups++;
			return "text";
		});
		const hook = defineExtension("demand")
			.use(db)
			.postRun(async ({ ctx }) => {
				expect(await ctx.db).toBe("text");
			});
		const app = new Crust("app")
			.provide(db())
			.extend(hook)
			.command("child", (c) =>
				(selected ? c.provide(db()) : c).action(async ({ ctx }) => await ctx.db),
			);
		expect(setups).toBe(0);
		expect(await run(app, ["child"])).toMatchObject({ status: "completed", result: "text" });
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
			new Crust("app").action(() => "ok"),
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
	const app = new Crust("app")
		.args({ name: "file", type: "string", required: true })
		.flags({ mode: { type: "string", required: true } })
		.action(({ args, flags }) => ({ args, flags }));
	const input = {
		args: { file: "file.txt", unknown: undefined },
		flags: { mode: "safe", unknown: undefined },
		unknown: undefined,
	};
	expect(await run(app, [], input)).toEqual({
		status: "completed",
		result: { args: { file: "file.txt" }, flags: { mode: "safe" } },
		exitCode: 0,
		stdout: "",
		stderr: "",
	});
});
