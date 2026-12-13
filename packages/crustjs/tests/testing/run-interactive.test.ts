import { input, runPrompt } from "@crustjs/prompts";
import { describe, expect, it, vi } from "vite-plus/test";

// `runInteractive()` from `crustjs/testing/interactive` driving real prompts.
import { Crust } from "../../src/index.ts";
import { runInteractive } from "../../src/testing/interactive.ts";

describe("runInteractive", () => {
	it("drives prompts and merges stderr with prompt frames", async () => {
		const app = new Crust("test-cli").action(async ({ stderr }) => {
			stderr("Starting");
			const name = await input({ message: "Name?" });
			stderr(`Hello, ${name}!`);
		});

		const run = runInteractive(app, []);
		await run.waitFor(/Name\?/);
		run.type("Ada");
		run.keys("return");
		await run.done;

		expect(run.screen()).toContain("Starting");
		expect(run.screen()).toContain("Hello, Ada!");
	});

	it("runs argv and resolves done with exactly what was written and the exit code", async () => {
		const app = new Crust("test-cli").command("greet", (command) =>
			command
				.flags({ loud: { type: "boolean" } })
				.action(async ({ flags, stdout, stderr, exitCode }) => {
					const name = await input({ message: "Name?" });
					stdout(flags.loud ? `HELLO, ${name}!` : `Hello, ${name}!`);
					stdout("Bye");
					stderr("note");
					exitCode(3);
				}),
		);

		const run = runInteractive(app, ["greet", "--loud"]);
		await run.waitFor(/Name\?/);
		expect(run.stdout()).toBe("");
		run.type("Ada");
		run.keys("return");

		expect(await run.done).toEqual({ stdout: "HELLO, Ada!\nBye\n", stderr: "note\n", exitCode: 3 });
		expect(run.stdout()).toBe("HELLO, Ada!\nBye\n");
		expect(run.screen()).not.toContain("HELLO, Ada!");
	});

	it("replaces process.env until done settles, and throws for an overlapping replacement", async () => {
		vi.stubEnv("CRUST_TEST_TOKEN", "from-shell");
		try {
			const app = new Crust("test-cli").action(async ({ stdout }) => {
				await input({ message: "Go?" });
				stdout(String(process.env.CRUST_TEST_TOKEN));
			});
			const run = runInteractive(app, [], { env: { CRUST_TEST_TOKEN: "given" } });
			expect(() => runInteractive(app, [], { env: {} })).toThrow("one after another");
			await run.waitFor(/Go\?/);
			run.keys("return");
			expect(await run.done).toMatchObject({ stdout: "given\n", exitCode: 0 });
			expect(process.env.CRUST_TEST_TOKEN).toBe("from-shell");
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("resizes the terminal the prompts and stderr see", async () => {
		const app = new Crust("test-cli").action(async ({ stderr }) => {
			await input({ message: "Name?" });
			stderr(`columns=${stderr.columns}`);
			stderr("x".repeat(30));
		});

		const run = runInteractive(app, []);
		await run.waitFor(/Name\?/);
		run.resize(20, 10);
		run.keys("return");
		await run.done;

		expect(run.screen()).toContain("columns=20");
		expect(run.screen()).toContain(`${"x".repeat(20)}\n${"x".repeat(10)}`);
	});

	it("rewraps the screen on resize, so a prompt's redraw keeps the lines above it", async () => {
		const message = "What is the name of the project you want?";
		const app = new Crust("test-cli").action(async ({ stderr }) => {
			stderr("HEADER LINE ABOVE THE PROMPT");
			await input({ message });
		});

		const run = runInteractive(app, []);
		await run.waitFor(/project you want/);
		run.resize(20, 10);
		run.type("x");
		await run.waitFor(/x/);
		expect(run.screen().startsWith("HEADER LINE ABOVE TH\nE PROMPT\n")).toBe(true);
		run.resize(80, 10);
		run.type("y");
		await run.waitFor(/xy/);
		run.keys("return");
		await run.done;

		const screen = run.screen();
		expect(screen.startsWith("HEADER LINE ABOVE THE PROMPT\n")).toBe(true);
		expect(screen.split(message)).toHaveLength(2);
	});

	it("cancels a waiting prompt with exit code 130, as Ctrl-C does", async () => {
		let cause: unknown;
		const app = new Crust("test-cli").action(async ({ signal }) => {
			signal.addEventListener("abort", () => {
				cause = signal.reason instanceof Error ? signal.reason.cause : undefined;
			});
			await input({ message: "Name?" });
		});

		const run = runInteractive(app, []);
		await run.waitFor(/Name\?/);
		run.cancel();

		expect(await run.done).toMatchObject({ exitCode: 130 });
		expect(cause).toBe("SIGINT");
	});

	it("exits 130 and reports the failure when drawing a prompt cancelled by Ctrl+C fails", async () => {
		const app = new Crust("test-cli").action(async () => {
			await runPrompt({
				render: () => "? Go",
				handleKey: (_key, state) => state,
				initialState: undefined,
				renderCancelled: () => {
					throw new Error("draw failed");
				},
			});
		});

		const run = runInteractive(app, []);
		await run.waitFor(/\? Go/);
		run.keys("ctrl+c");

		expect(await run.done).toEqual({ stdout: "", stderr: "Error: draw failed\n", exitCode: 130 });
	});

	it("cancels the run when waitFor times out, so the environment is restored", async () => {
		vi.stubEnv("CRUST_TEST_TOKEN", "from-shell");
		try {
			const app = new Crust("test-cli").action(async () => {
				await input({ message: "Name?" });
			});
			const run = runInteractive(app, [], { env: {} });
			await expect(run.waitFor(/never rendered/, 50)).rejects.toThrow("timed out");
			expect(await run.done).toMatchObject({ exitCode: 130 });
			expect(process.env.CRUST_TEST_TOKEN).toBe("from-shell");
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
