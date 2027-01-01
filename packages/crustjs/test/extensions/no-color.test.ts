import { createStyle, red } from "@crustjs/style";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { help } from "../../src/extensions/help.ts";
import { noColor } from "../../src/extensions/no-color.ts";
import { bindInput, defineCommand, defineExtension } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";

beforeEach(() => {
	// Ambient NO_COLOR/FORCE_COLOR (e.g. CI runners) must not leak into the
	// color-flag tests.
	vi.stubEnv("NO_COLOR", undefined);
	vi.stubEnv("FORCE_COLOR", undefined);
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("noColor", () => {
	it("noColor --color clears NO_COLOR during the run and restores it after", async () => {
		vi.stubEnv("NO_COLOR", "1");
		let seenNoColor: string | undefined = "unset";

		const app = defineCommand("app")
			.extend(noColor())
			.action(() => {
				seenNoColor = process.env.NO_COLOR;
			});

		await captureExecute(app, ["--color"]);

		expect(seenNoColor).toBeUndefined();
		expect(process.env.NO_COLOR).toBe("1");
	});

	it("noColor fails fast when an overlapping run uses the opposing flag", async () => {
		const { promise: blockA, resolve: releaseA } = Promise.withResolvers<void>();
		let ranB = false;

		const appA = defineCommand("a")
			.extend(noColor())
			.action(() => blockA);
		const appB = defineCommand("b")
			.extend(noColor())
			.action(() => {
				ranB = true;
			});

		// A (--color) starts and stays pending; B (--no-color) must be rejected
		// in setup rather than flipping the shared env under A.
		const runA = captureExecute(appA, ["--color"]);
		const runB = await captureExecute(appB, ["--no-color"]);

		expect(runB.exitCode).toBe(1);
		expect(ranB).toBe(false);
		expect(runB.stderr).toBe(
			"Error: noColor: cannot start a --color run while a --no-color run is in flight (or vice versa); opposing overlapping runs share process.env\n",
		);
		expect(process.env.FORCE_COLOR).toBe("3");
		expect(process.env.NO_COLOR).toBeUndefined();
		// A failure before setup still prints, in the colors A set.
		expect(await captureExecute(appB, ["--bogus", "--no-color"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown flag "--bogus"\n',
			exitCode: 2,
		});
		expect(process.env.FORCE_COLOR).toBe("3");
		expect(process.env.NO_COLOR).toBeUndefined();

		releaseA();
		expect((await runA).exitCode).toBe(0);
		expect(process.env.FORCE_COLOR).toBeUndefined();
		expect(process.env.NO_COLOR).toBeUndefined();

		// The rejected run must not have pinned the direction: the opposite
		// flag works again once the in-flight run has finished.
		expect((await captureExecute(appB, ["--no-color"])).exitCode).toBe(0);
		expect(ranB).toBe(true);
	});

	it("noColor allows overlapping same-direction runs and restores env after both", async () => {
		vi.stubEnv("NO_COLOR", "1");

		const { promise: blockA, resolve: releaseA } = Promise.withResolvers<void>();
		let seenNoColorB: string | undefined = "unset";

		const appA = defineCommand("a")
			.extend(noColor())
			.action(() => blockA);
		const appB = defineCommand("b")
			.extend(noColor())
			.action(() => {
				seenNoColorB = process.env.NO_COLOR;
			});

		const runA = captureExecute(appA, ["--color"]);
		expect((await captureExecute(appB, ["--color"])).exitCode).toBe(0);
		expect(seenNoColorB).toBeUndefined();
		// A is still in flight, so the override must survive B finishing.
		expect(process.env.FORCE_COLOR).toBe("3");
		expect(process.env.NO_COLOR).toBeUndefined();

		releaseA();
		expect((await runA).exitCode).toBe(0);
		expect(process.env.FORCE_COLOR).toBeUndefined();
		expect(process.env.NO_COLOR).toBe("1");
	});

	it("noColor applies a typed flag while a failure prints, also one that came before its setup", async () => {
		const seen: Array<string | undefined> = [];
		const observer = defineExtension("observer").onError(
			() => () => void seen.push(process.env.NO_COLOR),
		);
		const failingSetup = defineExtension("failing-setup").setup(() => {
			throw new Error("setup failed");
		});
		const failingPostRun = defineExtension("failing-post-run").postRun(() => {
			throw new Error("postRun failed");
		});
		for (const [app, argv] of [
			// Rendered after cleanup restored what setup applied.
			[
				defineCommand("app")
					.extend(noColor(), observer, failingPostRun)
					.action(() => {}),
				["--no-color"],
			],
			[
				defineCommand("app")
					.extend(observer, noColor())
					.action(() => {}),
				["--bogus", "--no-color"],
			],
			[
				defineCommand("app")
					.extend(failingSetup, noColor(), observer)
					.action(() => {}),
				["--no-color"],
			],
			[
				defineCommand("app")
					.extend(noColor(), observer)
					.action(() => {
						throw new Error("boom");
					}),
				["--no-color"],
			],
		] as const) {
			seen.length = 0;
			await captureExecute(app, [...argv]);
			expect(seen).toEqual(["1"]);
			expect(process.env.NO_COLOR).toBeUndefined();
		}
	});

	it("noColor applies a typed flag before a renderer is chosen for an argv failure", async () => {
		// A selector that styles once, as a renderer that builds its formatter when chosen does.
		const styled = defineExtension("styled", { scope: "root" }).renderer((ctx) => {
			const errorText = createStyle({ output: ctx.stderr })(red);
			return {
				text: ctx.stdout.write,
				diag: ctx.stderr.write,
				error: (error) => ctx.stderr(errorText(error instanceof Error ? error.message : "")),
			};
		});
		const app = defineCommand("app")
			.extend(styled, noColor())
			.action(() => {
				throw new Error("boom");
			});
		const run = (argv: Array<string>) =>
			captureExecute(app, argv, { isTTY: true, env: { FORCE_COLOR: "1" }, raw: true });

		expect((await run([])).stderr).toBe("\u001b[31mboom\u001b[39m\n");
		expect(await run(["--bogus", "--no-color"])).toEqual({
			stdout: "",
			stderr: 'Unknown flag "--bogus"\n',
			exitCode: 2,
		});
		expect((await run(["--no-color"])).stderr).toBe("boom\n");
	});

	it("noColor leaves a flag another Extension bound, not typed, to its setup", async () => {
		const seen: Array<string | undefined> = [];
		const observer = defineExtension("observer").onError(
			() => () => void seen.push(process.env.NO_COLOR),
		);
		const binding = defineExtension("binding").setup((ctx) => {
			bindInput(ctx, { flags: { color: false } });
			throw new Error("setup failed");
		});
		const app = defineCommand("app")
			.extend(binding, noColor(), observer)
			.action(() => {});

		await captureExecute(app, []);

		expect(seen).toEqual([undefined]);
	});

	it("noColor overrides ambient FORCE_COLOR during help and restores it after", async () => {
		vi.stubEnv("FORCE_COLOR", "3");

		const app = defineCommand("app").extend(noColor()).extend(help());

		const { stdout } = await captureExecute(app, ["--help", "--no-color"], { raw: true });

		expect(process.env.FORCE_COLOR).toBe("3");
		expect(process.env.NO_COLOR).toBeUndefined();
		expect(stdout).toContain("Usage:");
		expect(stdout).not.toContain("\u001b[");
	});
});
