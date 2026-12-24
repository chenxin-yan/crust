import { setTimeout } from "node:timers/promises";

import { bold } from "@crustjs/style";
import { describe, expect, it, vi } from "vite-plus/test";

import { defineCommand, defineContext } from "../../src/index.ts";
import { runInteractive } from "../../src/testing/interactive.ts";

describe("runInteractive", () => {
	it("keeps bytes as written and shows a character split across stderr writes", async () => {
		const app = defineCommand("test-cli").action(({ stdout, stderr }) => {
			const reused = Buffer.from("a");
			stdout.write(reused);
			stderr.write(reused);
			reused[0] = 0x62;
			stdout.write(reused);
			stderr.write(reused);
			stderr.write(Uint8Array.of(0xc3));
			stderr.write(Uint8Array.of(0xa9));
		});

		const run = runInteractive(app, []);
		await run.waitFor(/abé/);
		expect(await run.done).toEqual({ stdout: "ab", stderr: "abé", exitCode: 0 });
		expect(run.stdout()).toBe("ab");
	});

	it("replaces the app's Contexts for the run with the provide option", async () => {
		const clock = defineContext("clock").setup(() => "real");
		const app = defineCommand("test-cli")
			.provide(clock())
			.use(clock)
			.action(async ({ ctx, stdout }) => stdout(await ctx.clock));

		const run = runInteractive(app, [], { provide: [clock.of("fake")] });

		expect(await run.done).toMatchObject({ stdout: "fake\n", exitCode: 0 });
	});

	it("strips escape codes under FORCE_COLOR unless raw is set", async () => {
		vi.stubEnv("FORCE_COLOR", "1");
		try {
			const app = defineCommand("test-cli").action(({ stdout, stderr }) => {
				stdout(bold("Done"));
				stderr(bold("Warn"));
			});
			const run = runInteractive(app, []);
			expect(await run.done).toMatchObject({ stdout: "Done\n", stderr: "Warn\n" });
			expect(run.stdout()).toBe("Done\n");
			const raw = runInteractive(app, [], { raw: true });
			expect(await raw.done).toMatchObject({
				stdout: "\u001b[1mDone\u001b[22m\n",
				stderr: "\u001b[1mWarn\u001b[22m\n",
			});
			expect(raw.stdout()).toBe("\u001b[1mDone\u001b[22m\n");
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("cancels the run with exit code 130, as Ctrl-C does", async () => {
		const app = defineCommand("test-cli").action(async ({ signal, stderr }) => {
			stderr("Waiting");
			await setTimeout(60_000, undefined, { signal });
		});

		const run = runInteractive(app, []);
		await run.waitFor(/Waiting/);
		run.cancel();

		expect(await run.done).toMatchObject({ exitCode: 130 });
	});

	it("resolves done with the failure's exit code and rendered error", async () => {
		const app = defineCommand("test-cli").action(({ stderr }) => {
			stderr("before failure");
			throw new Error("boom");
		});

		const run = runInteractive(app, []);
		await expect(run.waitFor(/never rendered/)).rejects.toThrow("exited with code 1");
		const result = await run.done;
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain("before failure\n");
		expect(result.stderr).toContain("boom");
		expect(run.screen()).toContain("boom");
	});

	it("waitFor fails when the application completes without matching", async () => {
		const app = defineCommand("test-cli").action(({ stderr }) => {
			stderr("done");
		});

		const run = runInteractive(app, []);
		await expect(run.waitFor(/never rendered/)).rejects.toThrow("already exited with code 0");
		await run.done;
	});
});
