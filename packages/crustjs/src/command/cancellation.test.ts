import { getTerminalSignal } from "@crustjs/utils/terminal";
import { describe, expect, it, beforeEach, afterEach, onTestFinished, vi } from "vite-plus/test";

import { defined, lineSink } from "../../tests/helpers.ts";
import { execute, Crust, defineContext, defineExtension } from "../index.ts";
import { run } from "./run-invocation.ts";

const quiet = { stdout: { write() {} }, stderr: { write() {} } };

/** Resolves once the action has started and is awaiting `ctx.signal`. */
function awaitingSignal() {
	let started!: () => void;
	const ready = new Promise<void>((resolve) => {
		started = resolve;
	});
	const action = ({ signal }: { signal: AbortSignal }) =>
		new Promise<never>((_, reject) => {
			signal.addEventListener("abort", () => reject(signal.reason), { once: true });
			started();
		});
	return { ready, action };
}

const failingConnection = (name = "connection") => ({
	async [Symbol.asyncDispose]() {
		throw new Error(`${name} close failed`);
	},
});

/** A generic error printer must not hide either disposal failure. */
async function cancelUnderRenderer(withCleanup: boolean) {
	const { ready, action } = awaitingSignal();
	const controller = new AbortController();
	const rendered: Array<unknown> = [];
	const cleanups: Array<unknown> = [];
	const stderr: Array<string> = [];
	const exitCode = execute(
		new Crust("cli")
			.extend(
				defineExtension("render")
					.onError((_error, ctx) => () => ctx.stderr("unexpected failure"))
					.renderer((ctx) => ({
						text: ctx.stdout.write,
						diag: ctx.stderr.write,
						error: (error) => rendered.push(error),
						...(withCleanup && { cleanup: (error: unknown) => cleanups.push(error) }),
					})),
			)
			.action(async (ctx) => {
				// oxlint-disable-next-line eslint/no-underscore-dangle -- held only for disposal
				await using _connection = failingConnection();
				// oxlint-disable-next-line eslint/no-underscore-dangle -- held only for disposal
				await using _cache = failingConnection("cache");
				return await action(ctx);
			}),
		{
			argv: [],
			io: { stdout: { write() {} }, stderr: lineSink(stderr) },
			signal: controller.signal,
		},
	);

	await ready;
	controller.abort(new DOMException("Caller cancelled.", "AbortError"));

	return { exitCode: await exitCode, rendered, cleanups, stderr };
}

// Guard listener: without it Core would re-raise SIGINT into the test runner.
const sigintGuard = () => {};

describe("invocation cancellation signal", () => {
	let originalExitCode: number | string | null | undefined;

	beforeEach(() => {
		originalExitCode = process.exitCode;
		process.exitCode = 0;
	});

	afterEach(() => {
		process.exitCode = originalExitCode ?? 0;
	});

	it("run() forwards the caller signal and reports its AbortError as a failed outcome", async () => {
		const { ready, action } = awaitingSignal();
		const controller = new AbortController();
		const outcome = run(new Crust("cli").action(action), [], {}, { signal: controller.signal });

		await ready;
		controller.abort(new DOMException("Caller cancelled.", "AbortError"));

		expect(await outcome).toMatchObject({ status: "failed", error: { name: "AbortError" } });
		expect(process.exitCode).toBe(0);
	});

	it("run() cancels Context setup and waits for its registered cleanup", async () => {
		const { ready, action: waitForSignal } = awaitingSignal();
		const controller = new AbortController();
		let cleanedUp = false;
		const resource = defineContext("resource").setup(async ({ signal, defer }) => {
			defer(async () => {
				await Promise.resolve();
				cleanedUp = true;
			});
			return waitForSignal({ signal });
		});
		const outcome = run(
			new Crust("cli").provide(resource()).action(({ ctx }) => ctx.resource),
			[],
			{},
			{ signal: controller.signal },
		);

		await ready;
		controller.abort();
		expect(await outcome).toMatchObject({ status: "failed", error: controller.signal.reason });
		expect(cleanedUp).toBe(true);
	});

	it("execute(app, { signal }) cancels silently with exit code 130", async () => {
		const { ready, action } = awaitingSignal();
		const controller = new AbortController();
		const stderr: Array<string> = [];
		const exitCode = execute(new Crust("cli").action(action), {
			argv: [],
			io: { stdout: { write() {} }, stderr: lineSink(stderr) },
			signal: controller.signal,
		});

		await ready;
		controller.abort(new DOMException("Caller cancelled.", "AbortError"));

		expect(await exitCode).toBe(130);
		expect(process.exitCode).toBe(130);
		expect(stderr).toEqual([]);
	});

	it("execute(app, { signal }) keeps exit code 130 when SIGTERM arrives after the caller cancelled", async () => {
		const before = process.listenerCount("SIGTERM");
		const controller = new AbortController();
		const started = Promise.withResolvers<void>();
		const released = Promise.withResolvers<void>();
		const exitCode = execute(
			new Crust("cli").action(async ({ signal }) => {
				started.resolve();
				await released.promise;
				signal.throwIfAborted();
			}),
			{ argv: [], io: quiet, signal: controller.signal },
		);

		await started.promise;
		expect(process.listenerCount("SIGTERM")).toBe(before + 1);
		controller.abort(new DOMException("Caller cancelled.", "AbortError"));
		// Invoke Core's listener directly: emitting a real SIGTERM would reach the test runner.
		defined(process.listeners("SIGTERM").at(-1), "a SIGTERM listener")("SIGTERM");
		released.resolve();

		expect(await exitCode).toBe(130);
	});

	it("keeps a caller's non-AbortError reason and renders it as an ordinary failure", async () => {
		const { ready, action } = awaitingSignal();
		const controller = new AbortController();
		const stderr: Array<string> = [];
		const exitCode = execute(new Crust("cli").action(action), {
			argv: [],
			io: { stdout: { write() {} }, stderr: lineSink(stderr) },
			signal: controller.signal,
		});

		await ready;
		controller.abort(new Error("deadline exceeded"));

		expect(await exitCode).toBe(1);
		expect(stderr).toEqual(["Error: deadline exceeded"]);
	});

	it.each([
		["SIGINT", 130],
		["SIGTERM", 143],
	] as const)(
		"execute() keeps the %s exit code %i when Context disposal fails after it",
		async (name, code) => {
			const { ready, action } = awaitingSignal();
			const seen: Array<unknown> = [];
			const stderr: Array<string> = [];
			const resource = defineContext("resource").setup(({ defer }) => {
				defer(() => {
					throw new Error("db close failed");
				});
			});
			const exitCode = execute(
				new Crust("cli")
					.provide(resource())
					.extend(
						defineExtension("errors").onError((error) => {
							seen.push(error);
						}),
					)
					.action(async (ctx) => {
						await ctx.ctx.resource;
						return action(ctx);
					}),
				{ argv: [], io: { stdout: { write() {} }, stderr: lineSink(stderr) } },
			);

			await ready;
			// Invoke Core's listener directly: emitting a real signal would reach the test runner.
			defined(process.listeners(name).at(-1), `a ${name} listener`)(name);

			expect(await exitCode).toBe(code);
			expect(process.exitCode).toBe(code);
			expect(seen).toEqual([]);
			expect(stderr).toEqual(["Cleanup failed: db close failed"]);
		},
	);

	it.each([
		["SIGINT", 130],
		["SIGTERM", 143],
	] as const)(
		"execute() passes each Context disposal failure after %s to the renderer's cleanup and exits %i",
		async (name, code) => {
			const { ready, action } = awaitingSignal();
			const cleanups: Array<unknown> = [];
			const stderr: Array<string> = [];
			const dbError = new Error("db close failed");
			const cacheError = new Error("cache close failed");
			const resource = defineContext("resource").setup(({ defer }) => {
				defer(() => {
					throw dbError;
				});
				defer(() => {
					throw cacheError;
				});
			});
			const exitCode = execute(
				new Crust("cli")
					.provide(resource())
					.extend(
						defineExtension("render").renderer((ctx) => ({
							text: ctx.stdout.write,
							diag: ctx.stderr.write,
							cleanup: (error) => cleanups.push(error),
						})),
					)
					.action(async (ctx) => {
						await ctx.ctx.resource;
						return action(ctx);
					}),
				{ argv: [], io: { stdout: { write() {} }, stderr: lineSink(stderr) } },
			);

			await ready;
			// Invoke Core's listener directly: emitting a real signal would reach the test runner.
			defined(process.listeners(name).at(-1), `a ${name} listener`)(name);

			expect(await exitCode).toBe(code);
			expect(process.exitCode).toBe(code);
			// Two failing cleanups reach Core as one SuppressedError; the renderer gets each failure.
			expect(cleanups).toEqual([dbError, cacheError]);
			expect(stderr).toEqual([]);
		},
	);

	it("execute() keeps exit code 130 and renders only the dispose failure when an action's await using fails while aborting", async () => {
		const { ready, action } = awaitingSignal();
		const controller = new AbortController();
		const seen: Array<unknown> = [];
		const stderr: Array<string> = [];
		const exitCode = execute(
			new Crust("cli")
				.extend(
					defineExtension("errors")
						.onError((_error, ctx) => () => ctx.stderr("unexpected failure"))
						.postRun((_ctx, outcome) => {
							seen.push(outcome);
						}),
				)
				.action(async (ctx) => {
					// oxlint-disable-next-line eslint/no-underscore-dangle -- held only for its disposal, so never read
					await using _connection = failingConnection();
					return await action(ctx);
				}),
			{
				argv: [],
				io: { stdout: { write() {} }, stderr: lineSink(stderr) },
				signal: controller.signal,
			},
		);

		await ready;
		controller.abort(new DOMException("Caller cancelled.", "AbortError"));

		expect(await exitCode).toBe(130);
		expect(process.exitCode).toBe(130);
		expect(seen).toEqual([
			{ status: "failed", error: expect.objectContaining({ name: "SuppressedError" }) },
		]);
		expect(stderr).toEqual(["Error: connection close failed"]);
	});

	it("renders a cancellation's cleanup failure through a renderer with cleanup, never its error", async () => {
		const { exitCode, rendered, cleanups, stderr } = await cancelUnderRenderer(true);

		expect(exitCode).toBe(130);
		expect(rendered).toEqual([]);
		expect(cleanups).toEqual([
			new Error("connection close failed"),
			new Error("cache close failed"),
		]);
		expect(stderr).toEqual([]);
	});

	it("renders a cancellation's cleanup failure through a renderer without cleanup, never its error", async () => {
		const { exitCode, rendered, stderr } = await cancelUnderRenderer(false);

		expect(exitCode).toBe(130);
		expect(rendered).toEqual([]);
		expect(stderr).toEqual(["Error: connection close failed", "Error: cache close failed"]);
	});

	it("keeps a suppressed SIGPIPE when the cleanup error is unreadable", async () => {
		const onError = vi.fn(() => {});
		const stderr: Array<string> = [];
		const app = new Crust("app").extend(defineExtension("observer").onError(onError)).action(() => {
			const closed = Object.assign(new DOMException("Closed", "AbortError"), { cause: "SIGPIPE" });
			throw Object.defineProperty(new SuppressedError(null, closed), "error", {
				get() {
					throw new Error("unreadable");
				},
			});
		});
		expect(await execute(app, { argv: [], io: { stderr: lineSink(stderr) } })).toBe(141);
		expect(onError).not.toHaveBeenCalled();
		expect(stderr).toEqual(["Error: [unreadable failure]"]);
	});

	it("preserves cancellation when postRun renames the error and disposal fails", async () => {
		const observer = defineExtension("observer")
			.setup(({ defer }) => {
				defer(() => {
					throw new Error("db close failed");
				});
			})
			.postRun((_ctx, outcome) => {
				if (outcome.status === "failed" && outcome.error instanceof Error) {
					outcome.error.name = "Error";
				}
			});
		const app = new Crust("cli").extend(observer).action(() => {
			throw Object.assign(new Error("stop"), { name: "AbortError" });
		});
		const stderr: Array<string> = [];
		expect(await execute(app, { argv: [], io: { stderr: lineSink(stderr) } })).toBe(130);
		expect(stderr).toEqual(["Cleanup failed: db close failed"]);
		expect(await run(app, [])).toMatchObject({
			status: "failed",
			exitCode: 130,
			error: { name: "SuppressedError" },
		});
	});

	it("labels a Context disposal failure after a postRun cancellation", async () => {
		const db = defineContext("db").setup(() => failingConnection("db"));
		const app = new Crust("cli")
			.provide(db())
			.extend(
				defineExtension("stop").postRun(() => {
					throw new DOMException("Cancelled", "AbortError");
				}),
			)
			.action(async ({ ctx }) => {
				await ctx.db;
			});
		const stderr: Array<string> = [];
		expect(await execute(app, { argv: [], io: { stderr: lineSink(stderr) } })).toBe(130);
		expect(stderr).toEqual(["Cleanup failed: db close failed"]);
	});

	it("execute() skips onError for a postRun AbortError and exits 130", async () => {
		const onError = vi.fn(() => {});
		const exitCode = await execute(
			new Crust("cli")
				.extend(
					defineExtension("late-abort")
						.postRun(() => {
							throw new DOMException("Cancelled during postRun.", "AbortError");
						})
						.onError(onError),
				)
				.action(() => {}),
			{ argv: [], io: quiet },
		);

		expect(exitCode).toBe(130);
		expect(process.exitCode).toBe(130);
		expect(onError).not.toHaveBeenCalled();
	});

	it("execute() exits 1 for an action's SuppressedError that does not wrap cancellation", async () => {
		const stderr: Array<string> = [];
		const exitCode = await execute(
			new Crust("cli").action(async () => {
				// oxlint-disable-next-line eslint/no-underscore-dangle -- held only for its disposal, so never read
				await using _connection = failingConnection();
				throw new Error("query failed");
			}),
			{ argv: [], io: { stdout: { write() {} }, stderr: lineSink(stderr) } },
		);

		expect(exitCode).toBe(1);
		expect(process.exitCode).toBe(1);
		expect(stderr).toEqual(["Error: connection close failed\nError: query failed"]);
	});

	it.each([
		["SIGINT", 130, "Interrupted by SIGINT."],
		["SIGTERM", 143, "Terminated by SIGTERM."],
	] as const)(
		"execute() turns the first %s into an AbortError on ctx.signal, exits %i and keeps listening until the invocation settles",
		async (name, code, message) => {
			const before = process.listenerCount(name);
			const { ready, action } = awaitingSignal();
			let reason: unknown;
			const cleanedUp = Promise.withResolvers<void>();
			let listenersDuringCleanup = -1;
			const app = new Crust("cli").action(async (ctx) => {
				try {
					await action(ctx);
				} finally {
					reason = ctx.signal.reason;
					await cleanedUp.promise;
					// A one-shot handler that re-raises when nobody listens (progress spinner) must still see Core here.
					listenersDuringCleanup = process.listenerCount(name);
				}
			});
			const exitCode = execute(app, { argv: [], io: quiet });

			await ready;
			expect(process.listenerCount(name)).toBe(before + 1);
			// Invoke Core's listener directly: emitting a real signal would reach the test runner.
			defined(process.listeners(name).at(-1), `a ${name} listener`)(name);
			cleanedUp.resolve();

			expect(await exitCode).toBe(code);
			expect(reason).toMatchObject({ name: "AbortError", message });
			expect(listenersDuringCleanup).toBe(before + 1);
			expect(process.listenerCount(name)).toBe(before);
		},
	);

	it("execute() on the process streams settles while a test fakes the global timers", async () => {
		vi.useFakeTimers();
		onTestFinished(() => void vi.useRealTimers());

		expect(
			await execute(
				new Crust("cli").action(() => {}),
				{ argv: [] },
			),
		).toBe(0);
	});

	it.each([
		["SIGINT", 130, "completes"],
		["SIGTERM", 143, "completes"],
		["SIGTERM", 143, "fails"],
	] as const)(
		"execute() exits with the %s code %i when the action ignores the abort and %s",
		async (name, code, outcome) => {
			const started = Promise.withResolvers<void>();
			const released = Promise.withResolvers<void>();
			const stderr: Array<string> = [];
			const exitCode = execute(
				new Crust("cli")
					.extend(
						defineExtension("errors").onError(
							(error, ctx) => () => ctx.stderr(`reported: ${String(error)}`),
						),
					)
					.action(async () => {
						started.resolve();
						await released.promise;
						if (outcome === "fails") {
							throw new Error("write failed");
						}
					}),
				{ argv: [], io: { ...quiet, stderr: lineSink(stderr) } },
			);

			await started.promise;
			// Invoke Core's listener directly: emitting a real signal would reach the test runner.
			defined(process.listeners(name).at(-1), `a ${name} listener`)(name);
			released.resolve();

			expect(await exitCode).toBe(code);
			expect(process.exitCode).toBe(code);
			expect(stderr).toEqual(outcome === "fails" ? ["reported: Error: write failed"] : []);
		},
	);

	it.each([
		["execute() with injected io", (app: Crust) => execute(app, { argv: [], io: quiet })],
		["execute() on the process streams", (app: Crust) => execute(app, { argv: [] })],
		["run()", (app: Crust) => run(app, [])],
	] as const)("%s exposes the invocation signal to terminal libraries", async (_, invoke) => {
		let seen: [AbortSignal | undefined, AbortSignal] | undefined;
		const app = new Crust("cli").action(async ({ signal }) => {
			await Promise.resolve();
			seen = [getTerminalSignal(), signal];
		});

		await invoke(app);

		expect(seen?.[0]).toBe(seen?.[1]);
		expect(getTerminalSignal()).toBeUndefined();
	});

	it("treats a SIGINT within 50 ms of the first as the same Ctrl-C relayed by a parent", async () => {
		vi.useFakeTimers({ toFake: ["performance"] });
		onTestFinished(() => void vi.useRealTimers());
		process.on("SIGINT", sigintGuard);
		onTestFinished(() => void process.removeListener("SIGINT", sigintGuard));
		const before = process.listenerCount("SIGINT");
		const { ready, action } = awaitingSignal();
		const released = Promise.withResolvers<void>();
		const app = new Crust("cli").action(async (ctx) => {
			try {
				await action(ctx);
			} finally {
				await released.promise;
			}
		});
		const exitCode = execute(app, { argv: [], io: quiet });
		await ready;
		const core = defined(process.listeners("SIGINT").at(-1), "a SIGINT listener");
		core("SIGINT");
		// `npm run` relays the terminal's SIGINT: the same press arrives again immediately.
		vi.advanceTimersByTime(1);
		core("SIGINT");
		expect(process.listenerCount("SIGINT")).toBe(before + 1);
		// 51 ms after the first: a second press removes Core's listener and leaves termination to the guard.
		vi.advanceTimersByTime(50);
		core("SIGINT");
		expect(process.listenerCount("SIGINT")).toBe(before);
		expect(process.listeners("SIGINT")).toContain(sigintGuard);
		released.resolve();
		expect(await exitCode).toBe(130);
	});

	it("shares one signal between Context setups, Extension hooks and the action, including the onError fallback context", async () => {
		const seen: Array<AbortSignal> = [];
		const dependency = defineContext("dependency").setup(({ signal }) => {
			seen.push(signal);
		});
		const resource = defineContext("resource")
			.use(dependency)
			.setup(async ({ ctx, signal }) => {
				seen.push(signal);
				await ctx.dependency;
			});
		const probe = defineExtension("probe")
			.preRun((ctx) => {
				seen.push(ctx.signal);
			})
			.onError((_error, ctx) => {
				seen.push(ctx.signal);
				return () => {};
			});
		const app = new Crust("cli")
			.extend(probe)
			.provide(dependency(), resource())
			.action(async ({ ctx, signal }) => {
				seen.push(signal);
				await ctx.resource;
			});

		await execute(app, { argv: [], io: quiet });
		expect(seen).toHaveLength(4);
		for (const signal of seen) {
			expect(signal).toBe(defined(seen[0], "a first signal"));
		}

		seen.length = 0;
		await execute(app, { argv: ["--bogus"], io: quiet });
		expect(seen).toHaveLength(1);
		expect(seen[0]).toBeInstanceOf(AbortSignal);
	});
});
