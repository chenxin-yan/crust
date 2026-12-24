import { describe, expect, it } from "vite-plus/test";

import { defineContext } from "../../src/api/context.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { run as runApp, runCommand } from "../../src/command/run-invocation.ts";

it("keeps safe pre-action shadowing, compatible bound replacement, and descendant locality", async () => {
	const text = defineContext("db").setup(() => "parent");
	const numeric = defineContext("db").setup(() => 42);
	const app = defineCommand("cli")
		.provide(text())
		.use(text)
		.action(async ({ ctx }) => (await ctx.db).toUpperCase())
		.add(
			defineCommand("before")
				.provide(numeric())
				.use(numeric)
				.action(async ({ ctx }) => (await ctx.db).toFixed()),
		)
		.add(
			defineCommand("compatible")
				.use(text)
				.action(async ({ ctx }) => (await ctx.db).toUpperCase())
				.provide(text.of("child")),
		)
		.add(
			defineCommand("nested")
				.use(text)
				.action(async ({ ctx }) => (await ctx.db).toUpperCase())
				.add(
					defineCommand("leaf")
						.provide(numeric())
						.use(numeric)
						.action(async ({ ctx }) => (await ctx.db).toFixed()),
				),
		);
	expect(await runApp(app, [])).toMatchObject({ status: "completed", result: "PARENT" });
	expect(await runApp(app, ["before"])).toMatchObject({ status: "completed", result: "42" });
	expect(await runApp(app, ["compatible"])).toMatchObject({ status: "completed", result: "CHILD" });
	expect(await runApp(app, ["nested"])).toMatchObject({ status: "completed", result: "PARENT" });
	expect(await runApp(app, ["nested", "leaf"])).toMatchObject({
		status: "completed",
		result: "42",
	});
});

it("replaces the action on the new builder without mutating the prior action", async () => {
	const text = defineContext("db").setup(() => "parent");
	const calls: Array<string> = [];
	const original = defineCommand("cli")
		.provide(text())
		.use(text)
		.action(async ({ ctx }) => {
			calls.push("old");
			return (await ctx.db).toUpperCase();
		});
	const replaced = original.action(async ({ ctx }) => {
		calls.push("new");
		return (await ctx.db).length;
	});
	expect(await runApp(original, [])).toMatchObject({ status: "completed", result: "PARENT" });
	expect(await runApp(replaced, [])).toMatchObject({ status: "completed", result: 6 });
	expect(calls).toEqual(["old", "new"]);
});

const runCommandApp = () =>
	defineCommand("cli")
		.add(
			defineCommand("deploy")
				.args({ name: "target", type: "string", required: true })
				.flags({ replicas: { type: "number", default: 1 } })
				.action(({ args, flags, stdout }) => {
					stdout(`deploying ${args.target}`);
					return { target: args.target, replicas: flags.replicas };
				}),
		)
		.add(defineCommand("fail").action(() => Promise.reject(new Error("broken"))))
		.add(
			defineCommand("wait").action(
				({ signal }) =>
					new Promise((resolve, reject) => {
						const abort = () => reject(signal.reason);
						if (signal.aborted) {
							abort();
						}
						signal.addEventListener("abort", abort);
						setTimeout(() => resolve("done"), 20);
					}),
			),
		);

describe("runCommand", () => {
	it("runs a command of the same application as run() does, capturing its output", async () => {
		const parentOut: Array<string> = [];
		const outcome = await runApp(
			runCommandApp().action((context) =>
				runCommand(context, ["deploy"], { args: { target: "api" } }),
			),
			[],
			{},
			{ stdout: (chunk) => void parentOut.push(String(chunk)) },
		);
		expect(outcome).toMatchObject({
			status: "completed",
			result: {
				status: "completed",
				result: { target: "api", replicas: 1 },
				stdout: "deploying api\n",
				exitCode: 0,
			},
		});
		expect(parentOut).toEqual([]);
	});

	it("passes stdin to the command, which is empty without it", async () => {
		const outcome = await runApp(
			defineCommand("cli")
				.add(defineCommand("cat").action(({ stdin }) => stdin.text()))
				.action(async (context) => [
					await runCommand(context, ["cat"], {}, { stdin: "piped" }),
					await runCommand(context, ["cat"]),
				]),
			[],
			{},
			{ stdin: "parent" },
		);
		expect(outcome).toMatchObject({
			result: [{ result: "piped" }, { result: "" }],
		});
	});

	it("resolves to a failed outcome without failing the caller", async () => {
		const outcome = await runApp(
			runCommandApp().action(async (context) => [
				await runCommand(context, ["fail"]),
				await runCommand(context, ["deploy"]),
				await runCommand(context, ["nope"]),
			]),
			[],
		);
		expect(outcome).toMatchObject({
			status: "completed",
			result: [
				{ status: "failed", error: new Error("broken"), exitCode: 1 },
				{ status: "failed", error: { code: "VALIDATION" }, exitCode: 2 },
				{ status: "failed", error: { code: "COMMAND_NOT_FOUND" }, exitCode: 2 },
			],
		});
	});

	it("is cancelled with the caller unless given its own signal", async () => {
		const outcomes: Array<unknown> = [];
		const run = (own?: AbortSignal) => {
			const controller = new AbortController();
			return runApp(
				runCommandApp().action(async (context) => {
					const pending = runCommand(context, ["wait"], {}, own && { signal: own });
					await new Promise((resolve) => {
						setTimeout(resolve, 5);
					});
					controller.abort();
					outcomes.push(await pending);
				}),
				[],
				{},
				{ signal: controller.signal },
			);
		};
		await run();
		await run(new AbortController().signal);
		expect(outcomes).toMatchObject([
			{ status: "failed", error: { name: "AbortError" }, exitCode: 130 },
			{ status: "completed", result: "done" },
		]);
	});

	it("gives concurrent calls their own Contexts and output", async () => {
		let setups = 0;
		const counter = defineContext("counter").setup(() => ++setups);
		const outcome = await runApp(
			defineCommand("cli")
				.provide(counter())
				.add(
					defineCommand("echo")
						.use(counter)
						.args({ name: "word", type: "string", required: true })
						.action(async ({ args, ctx, stdout }) => {
							const id = await ctx.counter;
							await new Promise((resolve) => {
								setTimeout(resolve, 5);
							});
							stdout(args.word);
							return id;
						}),
				)
				.action((context) =>
					Promise.all([
						runCommand(context, ["echo"], { args: { word: "a" } }),
						runCommand(context, ["echo"], { args: { word: "b" } }),
					]),
				),
			[],
		);
		expect(outcome).toMatchObject({
			status: "completed",
			result: [
				{ status: "completed", stdout: "a\n" },
				{ status: "completed", stdout: "b\n" },
			],
		});
		const results =
			outcome.status === "completed" ? outcome.result.map((o) => "result" in o && o.result) : [];
		expect(results.toSorted((a, b) => Number(a) - Number(b))).toEqual([1, 2]);
	});
});
