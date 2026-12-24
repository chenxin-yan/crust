import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";

import { shellQuote, which } from "@crustjs/utils/process";
import { withTerminalIO } from "@crustjs/utils/terminal";
import { expect, it, vi } from "vite-plus/test";

import { NonInteractiveError, runTui } from "../src/vercel.ts";

function terminal() {
	const raw: Array<boolean> = [];
	const input = Object.assign(new PassThrough(), {
		isTTY: true,
		setRawMode: (enabled: boolean) => raw.push(enabled),
	});
	const output = Object.assign(new PassThrough(), { isTTY: true, columns: 20, rows: 4 });
	return { input, output, raw };
}

it("rejects before mounting in machine mode, on pipes or after cancellation", async () => {
	const { input, output } = terminal();
	const mount = vi.fn(() => ({ view() {} }));
	await expect(
		withTerminalIO({ interactive: false }, () => runTui(mount, { input, output })),
	).rejects.toBeInstanceOf(NonInteractiveError);
	await expect(runTui(mount, { input: new PassThrough(), output })).rejects.toMatchObject({
		code: "NON_INTERACTIVE",
	});
	await expect(runTui(mount, { input, output: new PassThrough() })).rejects.toBeInstanceOf(
		NonInteractiveError,
	);
	const reason = new Error("cancelled");
	await expect(runTui(mount, { input, output, signal: AbortSignal.abort(reason) })).rejects.toBe(
		reason,
	);
	expect(mount).not.toHaveBeenCalled();
	expect(output.readableLength).toBe(0);
});

it("restores the terminal before resolving on a handled key", async () => {
	const { input, output, raw } = terminal();
	const ready = Promise.withResolvers<void>();
	const done = runTui(
		({ stop }) => ({
			view: () => ready.resolve(),
			keys(key) {
				if (key.text !== "q") {
					return false;
				}
				stop();
				return true;
			},
		}),
		{ input, output },
	);
	await ready.promise;
	input.write("q");
	await done;
	expect(raw).toEqual([true, false]);
	expect(input.listenerCount("data")).toBe(0);
	expect(output.listenerCount("resize")).toBe(0);
});

it.each(["abort", "view", "keys"])(
	"restores the terminal and propagates %s failures",
	async (scenario) => {
		const { input, output, raw } = terminal();
		const controller = new AbortController();
		const reason = new Error(scenario);
		const done = runTui(
			() => ({
				view() {
					if (scenario === "view") {
						throw reason;
					}
					if (scenario === "abort") {
						controller.abort(reason);
					}
				},
				keys() {
					throw reason;
				},
			}),
			{ input, output, signal: controller.signal },
		);
		if (scenario === "keys") {
			input.write("q");
		}
		await expect(done).rejects.toBe(reason);
		expect(raw).toEqual([true, false]);
	},
);

// Ctrl+C sets process.exitCode and a real signal exits the process. Exercise both in a child.
const script = process.platform === "linux" ? which("script") : undefined;
it.skipIf(!script).each([
	["ctrl-c", 130, "AbortError"],
	["signal", 143, "SIGTERM"],
] as const)("restores a PTY before %s cleanup", (scenario, code, marker) => {
	const fixture = resolve(import.meta.dirname, "./fixtures/vercel.ts");
	const command = [process.execPath, fixture, scenario].map(shellQuote).join(" ");
	const result = spawnSync(script ?? "script", ["-qec", command, "/dev/null"], {
		encoding: "utf8",
		timeout: 5000,
		env: { ...process.env, TERM: "xterm-256color" },
	});
	expect(result.status, result.stdout).toBe(code);
	const restored = result.stdout.lastIndexOf("\u001b[?1049l");
	expect(restored).toBeGreaterThan(-1);
	expect(result.stdout.indexOf(`cleanup:${marker}`)).toBeGreaterThan(restored);
});
