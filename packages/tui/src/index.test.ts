import { spawnSync } from "node:child_process";
import { PassThrough, Writable } from "node:stream";
import { fileURLToPath } from "node:url";

import { withTerminalIO } from "@crustjs/utils/terminal";
import { describe, expect, it } from "vite-plus/test";

import type { TuiObservation, TuiOutcome, TuiScenario } from "../tests/fixtures/run-tui.ts";
import { asReadStream, asWriteStream } from "../tests/helpers.ts";
import { NonInteractiveError, runTui } from "./index.ts";

const fixture = fileURLToPath(new URL("../tests/fixtures/run-tui.ts", import.meta.url));

function isOutcome(value: unknown): value is TuiOutcome {
	if (typeof value !== "object" || value === null || !("status" in value)) {
		return false;
	}
	if (value.status === "resolved") {
		return "valueType" in value && typeof value.valueType === "string";
	}
	return (
		value.status === "rejected" &&
		"name" in value &&
		typeof value.name === "string" &&
		"message" in value &&
		typeof value.message === "string" &&
		"isMountFailure" in value &&
		typeof value.isMountFailure === "boolean"
	);
}

/** The `typeof` of each field a scenario may print; JSON leaves out the ones it did not observe. */
const observationFields = new Map<string, string>(
	Object.entries({
		outcome: "object",
		rendererDestroyed: "boolean",
		manualTeardownReached: "boolean",
		keypressListenersBefore: "number",
		stdinDataListeners: "number",
		closedOnSettle: "boolean",
		mounts: "number",
	} satisfies Record<keyof TuiObservation, string>),
);

function isObservation(value: unknown): value is TuiObservation {
	return (
		typeof value === "object" &&
		value !== null &&
		"outcome" in value &&
		isOutcome(value.outcome) &&
		Object.entries(value).every(([key, field]) => typeof field === observationFields.get(key))
	);
}

/** @crustjs/tui supports Bun only (see engines), so the scenario runs on Bun, not the Node test runner. */
function observe(scenario: TuiScenario): TuiObservation {
	const result = spawnSync("bun", [fixture, scenario], { encoding: "utf8", timeout: 10_000 });
	expect(result.status, result.stderr).toBe(0);
	const observation = result.stdout.match(/^OBSERVATION (.+)$/m)?.[1];
	if (observation === undefined) {
		throw new Error(`Expected an OBSERVATION line, got:\n${result.stdout}`);
	}
	const observed: unknown = JSON.parse(observation);
	if (!isObservation(observed)) {
		throw new Error(`Expected a TuiObservation, got ${observation}`);
	}
	return observed;
}

describe("runTui", () => {
	it("rejects before mounting when stdin is not a TTY", async () => {
		let mounted = false;
		const stdin = Object.assign(new PassThrough(), { isTTY: false });
		const stdout = Object.assign(new Writable({ write() {} }), { isTTY: true });

		await expect(
			runTui(
				() => {
					mounted = true;
				},
				{
					stdin: asReadStream(stdin),
					stdout: asWriteStream(stdout),
				},
			),
		).rejects.toBeInstanceOf(NonInteractiveError);
		expect(mounted).toBe(false);
	});

	it("respects a non-interactive scope even with explicit TTY streams", async () => {
		const stdin = asReadStream(Object.assign(new PassThrough(), { isTTY: true }));
		const stdout = Object.assign(new PassThrough(), { isTTY: true });
		await expect(
			withTerminalIO({ interactive: false }, () =>
				runTui((renderer) => renderer.destroy(), { stdin, stdout: asWriteStream(stdout) }),
			),
		).rejects.toBeInstanceOf(NonInteractiveError);
		expect(stdout.readableLength).toBe(0);
	});

	it("destroys the renderer and rethrows when mounting fails", () => {
		const { outcome, rendererDestroyed } = observe("mount-failure");

		expect(outcome).toMatchObject({ status: "rejected", isMountFailure: true });
		expect(rendererDestroyed).toBe(true);
	});

	it("rejects with AbortError when Ctrl+C destroys the renderer", () => {
		expect(observe("ctrl-c-aborts").outcome).toMatchObject({
			status: "rejected",
			name: "AbortError",
		});
	});

	it("settles on destroy while an async mount is still pending", () => {
		const { outcome, keypressListenersBefore, stdinDataListeners } = observe(
			"destroy-during-pending-mount",
		);

		expect(outcome).toEqual({ status: "resolved", valueType: "undefined" });
		expect(keypressListenersBefore).toBeGreaterThan(0);
		expect(stdinDataListeners).toBe(0);
	});

	it("treats Ctrl+C with extra modifiers as a normal key, not cancellation", () => {
		expect(observe("ctrl-shift-c").outcome).toEqual({
			status: "resolved",
			valueType: "undefined",
		});
	});

	// OpenTUI's exitOnCtrlC lowercases an ASCII uppercase baseCode (67 "C") before matching.
	it.each([99, 67] as const)("detects Ctrl+C through baseCode %i on non-Latin layouts", (code) => {
		expect(observe(`ctrl-c-base-code-${code}`).outcome).toMatchObject({
			status: "rejected",
			name: "AbortError",
		});
	});

	// OpenTUI only falls back to baseCode when the typed key is one non-ASCII character.
	it("treats a Latin key with a Ctrl+C baseCode as a normal key", () => {
		expect(observe("ctrl-j-latin-base-code-99").outcome).toEqual({
			status: "resolved",
			valueType: "undefined",
		});
	});

	it("settles only after the renderer has restored the terminal", () => {
		const { outcome, closedOnSettle } = observe("waits-for-close");

		expect(outcome).toEqual({ status: "resolved", valueType: "undefined" });
		expect(closedOnSettle).toBe(true);
	});

	it("rejects when the output stream fails", () => {
		expect(observe("output-failure").outcome).toMatchObject({
			status: "rejected",
			message: "output failed",
			isMountFailure: false,
		});
	});

	it("destroys the renderer and rejects with the reason when the signal aborts", () => {
		const { outcome, rendererDestroyed } = observe("signal-aborts");

		expect(outcome).toMatchObject({ status: "rejected", name: "AbortError" });
		expect(rendererDestroyed).toBe(true);
	});

	it("skips mount and rejects with the reason when the signal aborts during renderer creation", () => {
		const { outcome, mounts } = observe("signal-aborts-during-creation");

		expect(outcome).toMatchObject({ status: "rejected", message: "cancelled" });
		expect(mounts).toBe(0);
	});

	it("rejects before creating a renderer when the signal has already aborted", async () => {
		const stdin = Object.assign(new PassThrough(), { isTTY: true });
		const stdout = Object.assign(new Writable({ write() {} }), { isTTY: true });
		let mounted = false;

		await expect(
			runTui(
				() => {
					mounted = true;
				},
				{
					stdin: asReadStream(stdin),
					stdout: asWriteStream(stdout),
					signal: AbortSignal.abort(new Error("cancelled")),
				},
			),
		).rejects.toThrow("cancelled");
		expect(mounted).toBe(false);
	});

	it("does not destroy on Ctrl+C when exitOnCtrlC is false", () => {
		const { outcome, rendererDestroyed, manualTeardownReached } = observe("ctrl-c-without-exit");

		expect(outcome).toEqual({ status: "resolved", valueType: "undefined" });
		expect(manualTeardownReached).toBe(true);
		expect(rendererDestroyed).toBe(true);
	});
});
