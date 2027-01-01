import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { run } from "../../src/command/run-invocation.ts";
import { execute, defineCommand, defineExtension } from "../../src/index.ts";
import type { InvocationOutcome, Renderer } from "../../src/index.ts";
import { executeCrust, lineSink } from "../support/helpers.ts";

const quiet = { stdout: { write() {} }, stderr: { write() {} } };

/** An Extension whose renderer logs its stream signals and passes text through. */
function loggingRenderer(log: Array<string>, overrides: Partial<Renderer> = {}) {
	return defineExtension("observe", { scope: "root" }).renderer((ctx) => ({
		text: ctx.stdout.write,
		diag: ctx.stderr.write,
		stream: () => void log.push("stream"),
		event: (event) => void log.push(`renderer ${String(event)}`),
		result: (value) => void log.push(`result ${String(value)}`),
		error: (error) => void log.push(`error ${String(error)}`),
		...overrides,
	}));
}

async function* countThenEnd() {
	yield 1;
	return "end";
}

describe("async generator actions", () => {
	it("delivers each event live to the renderer, then the caller, and returns the result", async () => {
		const log: Array<string> = [];
		const outcomes: Array<InvocationOutcome> = [];
		const observe = loggingRenderer(log).postRun((_ctx, outcome) => void outcomes.push(outcome));
		const app = defineCommand("cli")
			.extend(observe)
			.action(async function* ({ stdout }) {
				log.push("start");
				yield 1;
				log.push("between");
				stdout("human");
				yield 2;
				return "done";
			});

		const outcome = await run(
			app,
			[],
			{},
			{ onEvent: (event) => log.push(`caller ${String(event)}`) },
		);

		expect(log).toEqual([
			"stream",
			"start",
			"renderer 1",
			"caller 1",
			"between",
			"renderer 2",
			"caller 2",
			"result done",
		]);
		expect(outcome).toMatchObject({ status: "completed", result: "done", events: [1, 2] });
		// Events are never printed; only stdout() writes are.
		expect(outcome.stdout).toBe("human\n");
		expect(outcomes).toEqual([{ status: "completed", result: "done" }]);
		expect(outcome.status === "completed" && Object.isFrozen(outcome.events)).toBe(true);
	});

	it("marks a generator that yields nothing with empty events, and a normal action with none", async () => {
		const outcomes: Array<InvocationOutcome> = [];
		const observe = defineExtension("observe").postRun(
			(_ctx, outcome) => void outcomes.push(outcome),
		);
		const app = defineCommand("cli")
			.extend(observe)
			.add(
				// oxlint-disable-next-line require-yield -- a generator that yields nothing still streams.
				defineCommand("stream").action(async function* () {
					return 1;
				}),
			)
			.add(defineCommand("plain").action(() => 1));

		expect(await run(app, ["stream"])).toMatchObject({
			status: "completed",
			result: 1,
			events: [],
		});
		expect(await run(app, ["plain"])).not.toHaveProperty("events");
		expect(outcomes).toEqual([
			{ status: "completed", result: 1 },
			{ status: "completed", result: 1 },
		]);
	});

	it("returns an async generator object an ordinary action returns as its result, undrained", async () => {
		let started = false;
		async function* count() {
			started = true;
			yield "a";
			return "b";
		}
		const generator = count();
		const app = defineCommand("cli").action(async () => generator);

		const outcome = await run(app, []);

		expect(outcome.status === "completed" && outcome.result).toBe(generator);
		expect(outcome).not.toHaveProperty("events");
		expect(started).toBe(false);
	});

	it("streams a generator a non-async action returns, as its type says", async () => {
		const app = defineCommand("cli").action(() => countThenEnd());

		const outcome = await run(app, []);

		expect(outcome).toMatchObject({ status: "completed", result: "end", events: [1] });
	});

	it("awaits an async onEvent before resuming the action, and fails when it rejects", async () => {
		const log: Array<string> = [];
		const app = defineCommand("cli").action(async function* () {
			yield 1;
			log.push("resumed");
			return 2;
		});

		await run(
			app,
			[],
			{},
			{
				onEvent: async () => {
					await new Promise((resolve) => {
						setTimeout(resolve, 5);
					});
					log.push("consumed");
				},
			},
		);
		const rejection = new Error("consumer failed");
		const failed = await run(
			app,
			[],
			{},
			{
				onEvent: async () => {
					throw rejection;
				},
			},
		);

		expect(log).toEqual(["consumed", "resumed"]);
		expect(failed).toMatchObject({ status: "failed", error: rejection, events: [1] });
	});

	it("treats an async iterable that is not a generator as an ordinary result", async () => {
		const iterable = {
			async *[Symbol.asyncIterator]() {
				yield 1;
			},
		};
		const app = defineCommand("cli").action(() => iterable);

		const outcome = await run(app, []);

		expect(outcome.status === "completed" && outcome.result).toBe(iterable);
		expect(outcome).not.toHaveProperty("events");
	});

	it("fails on a throw mid-stream, keeping the events yielded before it", async () => {
		const outcomes: Array<InvocationOutcome> = [];
		const observe = defineExtension("observe").postRun(
			(_ctx, outcome) => void outcomes.push(outcome),
		);
		const failure = new Error("boom");
		const app = defineCommand("cli")
			.extend(observe)
			.action(async function* () {
				yield "first";
				throw failure;
			});

		expect(await run(app, [])).toMatchObject({
			status: "failed",
			error: failure,
			events: ["first"],
		});
		expect(outcomes).toEqual([{ status: "failed", error: failure }]);
		const executed = await executeCrust(app, []);
		expect(executed.exitCode).toBe(1);
		expect(executed.stderr).toBe("Error: boom");
	});

	it("signals the renderer that a generator streams before its failure, and never for a normal action", async () => {
		const log: Array<string> = [];
		const app = defineCommand("cli")
			.extend(loggingRenderer(log))
			.add(
				// oxlint-disable-next-line require-yield -- it throws before yielding on purpose.
				defineCommand("stream").action(async function* () {
					throw new Error("early");
				}),
			)
			.add(
				defineCommand("plain").action(() => {
					throw new Error("plain");
				}),
			);

		expect((await executeCrust(app, ["stream"])).exitCode).toBe(1);
		expect((await executeCrust(app, ["plain"])).exitCode).toBe(1);
		expect(log).toEqual(["stream", "error Error: early", "error Error: plain"]);
	});

	it("fails when the signal aborts during the generator's final step", async () => {
		const controller = new AbortController();
		const app = defineCommand("cli").action(async function* () {
			yield 1;
			controller.abort(new DOMException("Caller cancelled.", "AbortError"));
			return 2;
		});

		const outcome = await run(app, [], {}, { signal: controller.signal });

		expect(outcome).toMatchObject({ status: "failed", error: { name: "AbortError" }, events: [1] });
	});

	it("closes the generator, finishing a finally block that yields, before postRun when the caller cancels", async () => {
		const controller = new AbortController();
		const log: Array<string> = [];
		const observe = loggingRenderer(log).postRun(() => void log.push("postRun"));
		const app = defineCommand("cli")
			.extend(observe)
			.action(async function* () {
				try {
					yield 1;
					yield 2;
				} finally {
					yield "closing";
					log.push("released");
				}
			});

		const outcome = await run(
			app,
			[],
			{},
			{ signal: controller.signal, onEvent: () => controller.abort() },
		);

		expect(outcome).toMatchObject({ status: "failed", error: { name: "AbortError" }, events: [1] });
		// Values yielded while closing are not events.
		expect(log).toEqual(["stream", "renderer 1", "released", "postRun"]);
	});

	it("closes the generator and fails when the renderer's event throws", async () => {
		let finalized = false;
		const failure = new Error("renderer failed");
		const strict = loggingRenderer([], {
			event: () => {
				throw failure;
			},
		});
		const app = defineCommand("cli")
			.extend(strict)
			.action(async function* () {
				try {
					yield 1;
					yield 2;
				} finally {
					finalized = true;
				}
			});

		expect(await run(app, [])).toMatchObject({ status: "failed", error: failure, events: [1] });
		expect(finalized).toBe(true);
	});

	it("keeps the consumer's failure when closing the generator also throws", async () => {
		const consumer = new Error("consumer");
		const close = new Error("close");
		const app = defineCommand("cli").action(async function* () {
			try {
				yield 1;
			} finally {
				// oxlint-disable-next-line no-unsafe-finally -- simulates a cleanup failure.
				throw close;
			}
		});

		const outcome = await run(
			app,
			[],
			{},
			{
				onEvent: () => {
					throw consumer;
				},
			},
		);

		expect(outcome.status).toBe("failed");
		const error = outcome.status === "failed" ? outcome.error : undefined;
		expect(error).toBeInstanceOf(SuppressedError);
		expect(error).toMatchObject({ error: close, suppressed: consumer });
	});

	it("exits 130 and prints the cleanup failure when closing a cancelled generator throws", async () => {
		const controller = new AbortController();
		const stderr: Array<string> = [];
		const app = defineCommand("cli").action(async function* () {
			try {
				yield 1;
			} finally {
				// oxlint-disable-next-line no-unsafe-finally -- simulates a cleanup failure.
				throw new Error("close");
			}
		});

		const previous = process.exitCode;
		try {
			const exitCode = await execute(app, {
				argv: [],
				io: { ...quiet, stderr: lineSink(stderr) },
				signal: controller.signal,
				onEvent: () => controller.abort(new DOMException("Caller cancelled.", "AbortError")),
			});

			expect(exitCode).toBe(130);
			expect(stderr).toEqual(["Error: close"]);
		} finally {
			process.exitCode = previous;
		}
	});

	it("validates the returned value with .result()", async () => {
		const app = defineCommand("cli")
			.result(z.object({ count: z.number() }))
			.action(async function* () {
				yield "progress";
				return { count: 1 };
			});
		const bad = defineCommand("cli")
			.result(z.number())
			.action(async function* () {
				yield "progress";
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- returns a string where `.result()` declares a number, as a value that escapes its type does
				return "1" as never;
			});

		expect(await run(app, [])).toMatchObject({
			status: "completed",
			result: { count: 1 },
			events: ["progress"],
		});
		expect(await run(bad, [])).toMatchObject({
			status: "failed",
			error: { code: "OUTPUT" },
			events: ["progress"],
		});
	});

	it("delivers events to execute()'s onEvent without printing them", async () => {
		const events: Array<unknown> = [];
		const stdout: Array<string> = [];
		const outcomes: Array<InvocationOutcome> = [];
		const app = defineCommand("cli")
			.extend(defineExtension("observe").postRun((_ctx, outcome) => void outcomes.push(outcome)))
			.action(async function* () {
				yield { step: 1 };
				return "ok";
			});

		const exitCode = await execute(app, {
			argv: [],
			io: { ...quiet, stdout: lineSink(stdout) },
			onEvent: (event) => events.push(event),
		});

		expect(exitCode).toBe(0);
		expect(events).toEqual([{ step: 1 }]);
		expect(outcomes).toEqual([{ status: "completed", result: "ok" }]);
		expect(stdout).toEqual([]);
	});
});
