import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";

import { shellQuote, which } from "@crustjs/utils/process";
import { withTerminalIO } from "@crustjs/utils/terminal";
import { Button, Dialog, Input } from "tui";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import { NonInteractiveError, runTui } from "../src/vercel.ts";

beforeEach(() => {
	vi.stubEnv("TERM", "xterm-256color");
	return () => {
		vi.unstubAllEnvs();
	};
});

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

it("rejects invisible full-screen apps on TERM=dumb but permits inline ones", async () => {
	vi.stubEnv("TERM", "dumb");
	const { input, output, raw } = terminal();
	const mount = vi.fn(({ stop }: { stop: () => void }) => ({ view: stop }));
	await expect(runTui(mount, { input, output })).rejects.toBeInstanceOf(NonInteractiveError);
	expect(mount).not.toHaveBeenCalled();
	await runTui(mount, { input, output, rows: 2 });
	expect(raw).toEqual([true, false]);
});

it("does not turn cancellation during mount into a successful stop", async () => {
	const controller = new AbortController();
	const reason = new Error("cancelled");
	const { input, output, raw } = terminal();
	await expect(
		runTui(
			({ stop }) => {
				controller.abort(reason);
				stop();
				return { view() {} };
			},
			{ input, output, signal: controller.signal },
		),
	).rejects.toBe(reason);
	expect(raw).toEqual([]);
});

it("keeps processing keys after a handled Ctrl+C and restores the terminal on stop", async () => {
	const { input, output, raw } = terminal();
	const ready = Promise.withResolvers<void>();
	const done = runTui(
		({ stop }) => ({
			view: () => ready.resolve(),
			keys(key) {
				if (key.text === "q") {
					stop();
					return true;
				}
				return key.ctrl && key.base === "c";
			},
		}),
		{ input, output },
	);
	await ready.promise;
	input.write("\u0003q");
	await done;
	expect(raw).toEqual([true, false]);
	expect(input.listenerCount("data")).toBe(0);
	expect(output.listenerCount("resize")).toBe(0);
});

it("keeps the focused button selected through stop", async () => {
	const { input, output } = terminal();
	const ready = Promise.withResolvers<void>();
	const events: Array<string> = [];
	const done = runTui(
		({ stop }) => ({
			view(frame) {
				for (const [y, label] of ["Dev", "Prod"].entries()) {
					Button.Root(
						frame,
						{
							id: label,
							label,
							onFocus: () => events.push(`focus ${label}`),
							onBlur: () => events.push(`blur ${label}`),
							onPress() {
								events.push(`press ${label}`);
								stop();
							},
						},
						(root) => Button.Content(root, { ...frame.rect, y, rows: 1 }),
					);
				}
				ready.resolve();
			},
		}),
		{ input, output },
	);
	await ready.promise;
	input.write("\t");
	input.write("\r");
	await done;
	expect(events).toEqual(["focus Dev", "blur Dev", "focus Prod", "press Prod"]);
});

it("accepts only the first click when a dialog button stops the app", async () => {
	const { input, output } = terminal();
	const ready = Promise.withResolvers<void>();
	const events: Array<string> = [];
	const done = runTui(
		({ stop }) => ({
			view(frame) {
				Dialog.Root(frame, { open: true }, (dialog) => {
					Dialog.Content(dialog, frame.rect, (content) => {
						Button.Root(
							frame,
							{
								label: "Save",
								onFocus: () => events.push("focus"),
								onBlur: () => events.push("blur"),
								onPress() {
									events.push("save");
									stop();
								},
							},
							(button) => Button.Content(button, content.rect),
						);
					});
				});
				ready.resolve();
			},
		}),
		{ input, output, mouse: true },
	);
	await ready.promise;
	const click = "\u001b[<0;3;2M\u001b[<0;3;2m";
	input.write(click + click);
	await done;
	expect(events).toEqual(["focus", "save"]);
});

it("leaves the submitted text in an uncontrolled inline input", async () => {
	vi.stubEnv("TERM", "dumb");
	const { input, output } = terminal();
	const ready = Promise.withResolvers<void>();
	let submitted: string | undefined;
	let screen = "";
	output.on("data", (chunk: Buffer) => {
		screen += chunk.toString();
	});
	const done = runTui(
		({ stop }) => ({
			view(frame) {
				Input.Root(
					frame,
					{
						placeholder: "Empty",
						onSubmit(value) {
							submitted = value;
							stop();
						},
					},
					(root) => Input.Field(root, frame.rect),
				);
				ready.resolve();
			},
		}),
		{ input, output, rows: 1 },
	);
	await ready.promise;
	input.write("prod");
	input.write("\r");
	await done;
	expect(submitted).toBe("prod");
	expect(screen.trimEnd()).toMatch(/prod$/);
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
function runInTerminal(scenario: string, code: number) {
	const fixture = resolve(import.meta.dirname, "./fixtures/vercel.ts");
	const command = [process.execPath, fixture, scenario].map(shellQuote).join(" ");
	const result = spawnSync(script ?? "script", ["-qec", command, "/dev/null"], {
		encoding: "utf8",
		timeout: 5000,
		env: { ...process.env, TERM: "xterm-256color" },
	});
	expect(result.status, result.stdout).toBe(code);
	return result.stdout;
}

it.skipIf(!script).each([
	["ctrl-c", 130, "AbortError presses:1"],
	["signal", 143, "SIGTERM"],
	["focus", 0, "FocusError"],
] as const)("restores a PTY before %s cleanup", (scenario, code, marker) => {
	const output = runInTerminal(scenario, code);
	const restored = output.lastIndexOf("\u001b[?1049l");
	expect(restored).toBeGreaterThan(-1);
	expect(output.indexOf(`cleanup:${marker}`)).toBeGreaterThan(restored);
});

it.skipIf(!script)("draws the final inline frame before Ctrl+C restores the terminal", () => {
	const output = runInTerminal("inline", 130);
	const restored = output.lastIndexOf("\u001b[?2004l");
	expect(restored).toBeGreaterThan(-1);
	expect(output.slice(0, restored)).toContain("Final");
	expect(output.indexOf("cleanup:AbortError presses:1")).toBeGreaterThan(restored);
});
