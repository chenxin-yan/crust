import { parseJsonText } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";

import { didYouMean, json, nextSteps } from "../src/extensions/index.ts";
import {
	defineCommand,
	defineContext,
	defineDiagnostic,
	defineExtension,
	run,
} from "../src/index.ts";
import { executeInProcess } from "../src/testing/capture.ts";
import { captureExecute } from "../src/testing/index.ts";

const notice = defineDiagnostic("NOTICE", (message: string) => ({ level: "notice", message }));

describe("defineDiagnostic", () => {
	it("captures only immutable, explicitly published data and narrows by definition", async () => {
		const warning = defineDiagnostic(
			"page.truncated-1",
			({ ids }: { ids: Array<number>; secret: string }) => ({
				level: "warning",
				message: "Partial page",
				details: { ids },
			}),
		);
		const other = defineDiagnostic("page.truncated-1", () => ({
			level: "warning",
			message: "Different shape",
			details: { count: 1 },
		}));
		const ids = [1];
		const record = warning({ ids, secret: "private" });
		ids.push(2);
		const app = defineCommand("app")
			.extend(json())
			.action(({ report }) => {
				report(record);
				return [];
			});
		const outcome = await run(app, [], { flags: { json: true } });
		expect(outcome).toMatchObject({ status: "completed", result: [], stdout: "[]\n" });
		expect(outcome.diagnostics[0]).toBe(record);
		expect(Object.isFrozen(outcome.diagnostics)).toBe(true);
		expect(Object.isFrozen(record)).toBe(true);
		expect(Object.isFrozen(record.details.ids)).toBe(true);
		const wire: unknown = JSON.parse(outcome.stderr);
		expect(wire).toEqual({
			type: "diagnostic",
			level: "warning",
			code: "page.truncated-1",
			message: "Partial page",
			details: { ids: [1] },
		});
		expect(warning.is(outcome.diagnostics[0])).toBe(true);
		const copy = Object.assign({}, record);
		for (const value of [other(), wire, copy, Object.create(record), null]) {
			expect(warning.is(value)).toBe(false);
		}
		const invalid = defineCommand("invalid").action(({ report }) => {
			report(copy);
		});
		expect(await run(invalid, [])).toMatchObject({ status: "failed", diagnostics: [], stderr: "" });
	});

	it("rejects invalid codes at definition and lossy details at creation", () => {
		expect(() => defineDiagnostic("not a code", () => ({ level: "notice", message: "x" }))).toThrow(
			TypeError,
		);
		const bad = defineDiagnostic("BAD", (value: number) => ({
			level: "notice",
			message: "x",
			details: { value },
		}));
		expect(() => bad(Number.NaN)).toThrow(TypeError);
		expect(() => bad(-0)).toThrow(TypeError);
	});
});

it("captures plain advice even when the output sink fails", async () => {
	const app = defineCommand("app").action(({ report }) => {
		report(notice("offline"));
		return 42;
	});
	const outcome = await run(
		app,
		[],
		{},
		{
			stderr() {
				throw new Error("closed");
			},
		},
	);
	expect(outcome).toMatchObject({
		status: "completed",
		result: 42,
		exitCode: 0,
		stderr: "offline\n",
		diagnostics: [{ message: "offline" }],
	});
});

it("does not crash a late reporter or change a settled run", async () => {
	const app = defineCommand("app").action(({ report }) => {
		report(notice("during"));
		return () => report(notice("late"));
	});
	const outcome = await run(app, []);
	if (outcome.status !== "completed") {
		throw new Error("Expected the action to complete");
	}
	outcome.result();
	expect(outcome.diagnostics.map((record) => record.message)).toEqual(["during"]);
	expect(outcome.stderr).toBe("during\n");
});

it("queues Context writes and reports from independent hooks in order until selection", async () => {
	const session = defineContext("session").setup(({ report, stderr, defer }) => {
		stderr("raw");
		report(notice("context"));
		defer(() => report(notice("close")));
		return 1;
	});
	const plugin = defineExtension("plugin")
		.use(session)
		.setup(async ({ ctx, report }) => {
			await ctx.session;
			report(notice("setup"));
		})
		.postRun(({ report }) => report(notice("post")));
	const renderer = defineExtension("renderer", { scope: "root" }).renderer(({ report, stderr }) => {
		report(notice("selector"));
		return {
			text: stderr.write,
			diag: stderr.write,
			diagnostic: (record) => stderr(`got ${record.message}`),
		};
	});
	const root = defineCommand("app").provide(session());
	for (const app of [root.extend(plugin, renderer), root.extend(renderer, plugin)]) {
		const outcome = await run(
			app.action(({ report }) => report(notice("action"))),
			[],
		);
		expect(outcome.stderr).toBe(
			"raw\ngot context\ngot setup\ngot selector\ngot action\ngot post\ngot close\n",
		);
		expect(outcome.diagnostics.map((record) => record.message)).toEqual([
			"context",
			"setup",
			"selector",
			"action",
			"post",
			"close",
		]);
	}
});

it("keeps reports from deprecations and failed setup off stdout without publishing flag values", async () => {
	const app = defineCommand("app")
		.extend(
			json(),
			defineExtension("fail").setup(({ report }) => {
				report(notice("setup"));
				throw new Error("offline");
			}),
		)
		.add(
			defineCommand("old", { deprecated: "Use new." }).flags({
				key: { type: "string", deprecated: "Use env." },
			}),
		);
	const outcome = await captureExecute(app, ["old", "--json", "--key", "private"]);
	expect(outcome).toMatchObject({ exitCode: 1, stdout: "" });
	expect(outcome.stderr).not.toContain("private");
	expect(outcome.stderr.trim().split("\n").map(parseJsonText)).toMatchObject([
		{ type: "diagnostic", code: "DEPRECATED_COMMAND", details: { command: "app old" } },
		{ type: "diagnostic", code: "DEPRECATED_FLAG", details: { flag: "key" } },
		{ type: "diagnostic", message: "setup" },
		{ message: "offline" },
	]);
});

it("frames JSON records after direct hook bytes, even before selection on an argv failure", async () => {
	const app = defineCommand("app")
		.extend(
			json(),
			didYouMean(),
			defineExtension("hint").onError((_, { report, stderr }) => {
				stderr.write(Buffer.from("partial"));
				report(notice("hint"));
			}),
		)
		.add(defineCommand("deploy").action(() => {}));
	const { exitCode, stderr } = await captureExecute(app, ["delpoy", "--json"]);
	expect(exitCode).toBe(2);
	const [partial, advice, error] = stderr.trim().split("\n");
	expect(partial).toBe("partial");
	expect(JSON.parse(advice ?? "")).toMatchObject({ type: "diagnostic", message: "hint" });
	expect(JSON.parse(error ?? "")).toMatchObject({
		code: "COMMAND_NOT_FOUND",
		message: expect.stringContaining("Did you mean"),
	});
});

it("flushes early reports by default when an argv error's selector fails", async () => {
	const app = defineCommand("app").extend(
		defineExtension("broken", { scope: "root" })
			.onError((_, { report }) => {
				report(notice("hint"));
			})
			.renderer(() => {
				throw new Error("selector");
			}),
	);
	expect(await captureExecute(app, ["--unknown"])).toEqual({
		exitCode: 2,
		stdout: "",
		stderr: 'hint\nError: Unknown flag "--unknown"\n',
	});
});

it("preserves a generator's one terminal error and reports explicit recovery steps separately", async () => {
	const app = defineCommand("app")
		.extend(
			nextSteps({ onError: () => [{ command: "app login", description: "Retry" }] }),
			json(),
			defineExtension("partial").preRun(({ stderr }) => stderr.write("partial")),
		)
		.flags({ key: { type: "string" } })
		.action(async function* ({ report }) {
			yield 1;
			report(notice("partial page"));
			throw new Error("offline");
		});
	const result = await captureExecute(app, ["--json", "--key", "private"]);
	expect(result.exitCode).toBe(1);
	expect(result.stdout).toBe(
		'{"type":"event","data":1}\n{"type":"error","error":{"message":"offline"}}\n',
	);
	expect(result.stderr).not.toContain("private");
	const [prefix, partial, steps] = result.stderr.trim().split("\n");
	expect(prefix).toBe("partial");
	expect(JSON.parse(partial ?? "")).toMatchObject({ type: "diagnostic", message: "partial page" });
	expect(JSON.parse(steps ?? "")).toMatchObject({
		type: "diagnostic",
		code: "NEXT_STEPS",
		details: { steps: [{ command: "app login", description: "Retry" }] },
	});
});

it("still presents queued advice once if a buffered text write fails", async () => {
	const session = defineContext("session").setup(({ stdout, report }) => {
		report(notice("before"));
		stdout("initial output");
		report(notice("after"));
		return true;
	});
	const app = defineCommand("app")
		.provide(session())
		.extend(
			defineExtension("view", { scope: "root" })
				.use(session)
				.setup(async ({ ctx }) => {
					await ctx.session;
				})
				.renderer(({ stderr }) => ({
					text() {
						throw new Error("write failed");
					},
					diag: stderr.write,
					diagnostic: ({ message }) => stderr(message),
				})),
		)
		.action(() => "unreachable");
	expect(await captureExecute(app, [])).toEqual({
		exitCode: 1,
		stdout: "",
		stderr: "before\nafter\nError: write failed\n",
	});
});

it("frames JSON advice after a nested write from a live run callback", async () => {
	let write: ((text: string) => void) | undefined;
	const app = defineCommand("app")
		.extend(json())
		.action(({ stderr, report }) => {
			write = stderr.write;
			stderr("start");
			report(notice("done"));
		});
	const outcome = await run(
		app,
		[],
		{ flags: { json: true } },
		{
			stderr(chunk) {
				if (chunk === "start\n") {
					write?.("progress");
				}
			},
		},
	);
	const lines = outcome.stderr.trimEnd().split("\n");
	expect(lines.slice(0, 2)).toEqual(["start", "progress"]);
	expect(parseJsonText(lines[2] ?? "")).toMatchObject({ code: "NOTICE", message: "done" });
});

it("frames the next JSON error after a rejected newline write", async () => {
	const app = defineCommand("app")
		.extend(json())
		.action(({ stderr }) => {
			stderr.write("prefix");
			stderr("lost");
		});
	let output = "";
	const exit = await executeInProcess(app, {
		argv: ["--json"],
		io: {
			stderr: {
				write(chunk) {
					if (chunk === "lost\n") {
						throw new Error("write failed");
					}
					output += String(chunk);
				},
			},
		},
	});
	expect(exit).toBe(1);
	expect(output).toBe('prefix\n{"message":"write failed"}\n');
});

it("falls back when the selector or diagnostic renderer throws and isolates simultaneous runs", async () => {
	const app = defineCommand("app")
		.extend(
			defineExtension("broken", { scope: "root" })
				.flags({ fail: { type: "boolean" } })
				.renderer(({ flags, report, stderr }) => {
					if (flags.fail) {
						report(notice("before failure"));
						throw new Error("selector");
					}
					return {
						text() {},
						diag: stderr.write,
						diagnostic() {
							throw new Error("renderer");
						},
					};
				}),
		)
		.action(({ report }) => report(notice("completed")));
	const [ok, failed] = await Promise.all([
		run(
			app,
			[],
			{},
			{
				stderr() {
					throw new Error("sink");
				},
			},
		),
		run(app, [], { flags: { fail: true } }),
	]);
	expect(ok).toMatchObject({
		status: "completed",
		exitCode: 0,
		stderr: "completed\n",
		diagnostics: [{ message: "completed" }],
	});
	expect(failed).toMatchObject({
		status: "failed",
		error: { message: "selector" },
		stderr: "before failure\n",
		diagnostics: [{ message: "before failure" }],
	});
});
