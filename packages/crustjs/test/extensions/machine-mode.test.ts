import { canPrompt, withTerminalIO } from "@crustjs/prompts";
import { createPromptIO } from "@crustjs/prompts/testing";
import { describe, expect, it } from "vite-plus/test";

import { confirmation, json } from "../../src/extensions/index.ts";
import { prompts } from "../../src/extensions/prompts.ts";
import { defineCommand, defineContext, defineExtension, execute, run } from "../../src/index.ts";
import { skills } from "../../src/skills/index.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { runInteractive } from "../../src/testing/interactive.ts";

describe("machine mode", () => {
	it.each(["json first", "prompts first"])(
		"validates without asking on a TTY (%s)",
		async (order) => {
			const app = defineCommand("deploy")
				.extend(
					...(order === "json first"
						? ([json(), prompts()] as const)
						: ([prompts(), json()] as const)),
				)
				.args({ name: "service", type: "string", required: true, prompt: "Which service?" })
				.action(({ args }) => args.service);
			const missing = runInteractive(app, ["--json"]);
			missing.keys("ctrl+c");
			const result = await missing.done;
			expect(result.exitCode).toBe(2);
			expect(result.stdout).toBe("");
			expect(result.stderr).toContain('"code":"VALIDATION"');
			expect(missing.screen()).not.toContain("Which service?");
			expect(await runInteractive(app, ["--json", "api"]).done).toEqual({
				stdout: '"api"\n',
				stderr: "",
				exitCode: 0,
			});
			const human = runInteractive(app, []);
			await human.waitFor(/Which service/);
			human.type("api");
			human.keys("enter");
			expect((await human.done).exitCode).toBe(0);
		},
	);

	it("does not turn unattended execution into consent", async () => {
		const app = defineCommand("demo")
			.extend(json(), confirmation())
			.use(confirmation)
			.action(async ({ ctx }) => {
				const ask = await ctx.confirm;
				await ask("Proceed?");
				return "done";
			});
		const session = runInteractive(app, ["--json"]);
		session.type("y");
		session.keys("enter");
		const result = await session.done;
		expect(result.stdout).toBe("");
		expect(result.stderr).toContain('"code":"CONFIRMATION_REQUIRED"');
		expect(result.exitCode).toBe(1);
		expect((await runInteractive(app, ["--json", "--yes"]).done).stdout).toBe('"done"\n');
	});

	it.each(["install", "repair", "uninstall"])(
		"skills %s requires an explicit scope under --json",
		async (command) => {
			const app = defineCommand("cli").extend(json(), skills({ autoUpdate: false }));
			const session = runInteractive(app, ["skills", command, "--json"]);
			session.keys("ctrl+c");
			const result = await session.done;
			expect(result.stdout).toBe("");
			expect(result.stderr).toContain('"code":"NON_INTERACTIVE"');
			expect(session.screen()).not.toContain("Select scope");
		},
	);

	it("denies prompts while initializing the invocation's input", async () => {
		const app = defineCommand("demo")
			.extend(json())
			.action(() => {});
		const observed: Array<boolean> = [];
		await withTerminalIO(createPromptIO().io, () =>
			execute(app, {
				argv: ["--json"],
				io: {
					get stdin() {
						observed.push(canPrompt());
						return undefined;
					},
				},
			}),
		);
		expect(observed).toEqual([false]);
	});

	it("isolates renderer decisions, including early Context pulls and nested terminal scopes", async () => {
		const tty = createPromptIO().io;
		const early = defineContext("early").setup(() => canPrompt());
		const cleanups: Array<boolean> = [];
		const observer = defineExtension("observer")
			.use(early)
			.setup(async ({ ctx, defer }) => {
				expect(await ctx.early).toBe(false);
				defer(() => {
					cleanups.push(canPrompt());
				});
			});
		const format = defineExtension("format", { scope: "root" })
			.flags({ quiet: { type: "boolean" } })
			.renderer(({ flags, stdout, stderr }) =>
				flags.quiet
					? { interactive: false, text: stdout.write, diag: stderr.write }
					: { text: stdout.write, diag: stderr.write, result() {} },
			);
		const app = defineCommand("app")
			.provide(early())
			.extend(observer, format)
			.action(async ({ stdout }) => {
				await Promise.resolve();
				stdout(String(withTerminalIO(tty, () => canPrompt(tty))));
			});
		await withTerminalIO(tty, async () => {
			const [quiet, human] = await Promise.all([
				captureExecute(app, ["--quiet"]),
				captureExecute(app, []),
			]);
			expect(quiet).toEqual({ exitCode: 0, stdout: "false\n", stderr: "" });
			expect(human).toEqual({ exitCode: 0, stdout: "true\n", stderr: "" });
			expect(cleanups).toHaveLength(2);
			expect(cleanups).toEqual(expect.arrayContaining([false, true]));
			const typed = defineCommand("typed").action(() => canPrompt());
			expect(await run(typed, [])).toMatchObject({ status: "completed", result: false });
			expect(canPrompt()).toBe(true);
		});
	});
});
