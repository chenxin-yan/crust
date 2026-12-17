import { setTimeout } from "node:timers/promises";

import { withTerminalIO } from "@crustjs/prompts";
import { createPromptIO } from "@crustjs/prompts/testing";
import type { Key } from "@crustjs/prompts/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { defined } from "../../tests/extensions/helpers.ts";
import { snapshot as snapshotApp, run, Crust, CrustError, defineCommand } from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import { commandInputSchema } from "../tooling.ts";
import { promptConfirmation } from "./confirmation-prompt.ts";
import { ConfirmationRequiredError, confirmation } from "./confirmation.ts";
import { help } from "./help.ts";
import { jsonInput } from "./json-input.ts";

const drop = defineCommand("drop", (cmd) =>
	cmd.use(confirmation).action(async ({ ctx, stdout }) => {
		const ask = await ctx.confirm;
		await ask("Drop the database?");
		stdout("dropped");
	}),
);

const app = new Crust("app").extend(confirmation()).add(drop);

/** Make fds 0 and 2 terminals: `canPrompt()` asks them when no stream was injected. */
function stubTerminalFds() {
	// A failed `fstat` leaves the answer to `isatty`.
	vi.spyOn(process.getBuiltinModule("node:fs"), "fstatSync").mockImplementation(() => {
		throw new Error("EPERM");
	});
	vi.spyOn(process.getBuiltinModule("node:tty"), "isatty").mockReturnValue(true);
}

/** A prompt harness whose streams are typed as the process terminal's, to stand in for it. */
function processTerminal() {
	const harness = createPromptIO();
	return {
		harness,
		// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment, typescript/no-unsafe-type-assertion -- a tty.ReadStream needs a terminal's file descriptor; the prompt harness stands in for it
		stdin: harness.io.input as typeof process.stdin,
		// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment, typescript/no-unsafe-type-assertion -- a tty.WriteStream needs a terminal's file descriptor; the prompt harness stands in for it
		stderr: harness.io.output as typeof process.stderr,
	};
}

/** Runs `app drop` on a fake TTY and presses `keys` once the prompt shows. */
async function answer(...keys: Array<Key>) {
	const harness = createPromptIO();
	const pending = withTerminalIO(harness.io, () => captureExecute(app, ["drop"]));
	while (!harness.screen().includes("Drop the database?")) {
		await setTimeout(5);
	}
	harness.keys(...keys);
	return { ...(await pending), screen: harness.screen() };
}

describe("confirmation", () => {
	// The prompt shows only outside CI; the runner may be a CI job.
	beforeEach(() => vi.stubEnv("CI", undefined));
	afterEach(() => vi.unstubAllEnvs());

	it.each(["--yes", "-y"])("resolves without asking under %s", async (flag) => {
		expect(await captureExecute(app, ["drop", flag])).toEqual({
			stdout: "dropped\n",
			stderr: "",
			exitCode: 0,
		});
	});

	it.each([
		["confirmation first", () => [confirmation(), jsonInput()] as const],
		["input first", () => [jsonInput(), confirmation()] as const],
	])("takes yes from --input (%s)", async (_order, extensions) => {
		const withInput = new Crust("app").extend(...extensions()).add(drop);

		expect(await captureExecute(withInput, ["drop", "--input", '{"yes":true}'])).toEqual({
			stdout: "dropped\n",
			stderr: "",
			exitCode: 0,
		});
	});

	it("fails with ConfirmationRequiredError naming --yes without a terminal", async () => {
		expect(await captureExecute(app, ["drop"])).toEqual({
			stdout: "",
			stderr: "Error: Confirmation required: Drop the database? Pass --yes to confirm.\n",
			exitCode: 1,
		});
		const outcome = await run(app, ["drop"]);
		expect(outcome.status === "failed" && outcome.error).toBeInstanceOf(ConfirmationRequiredError);
		expect(outcome.status === "failed" && outcome.error).toMatchObject({
			code: "CONFIRMATION_REQUIRED",
		});
	});

	it("fails with ConfirmationRequiredError on the process terminal under CI", async () => {
		vi.stubEnv("CI", "true");
		stubTerminalFds();
		// A terminal on stdin that would answer yes, so only the CI check can refuse to ask.
		const { harness, stdin } = processTerminal();
		vi.spyOn(process, "stdin", "get").mockReturnValue(stdin);
		harness.keys("y", "enter");
		try {
			// An injected output keeps `captureExecute`'s bridge from replacing the terminal.
			expect(
				await withTerminalIO({ output: harness.io.output }, () => captureExecute(app, ["drop"])),
			).toEqual({
				stdout: "",
				stderr: "Error: Confirmation required: Drop the database? Pass --yes to confirm.\n",
				exitCode: 1,
			});
		} finally {
			vi.restoreAllMocks();
		}
	});

	it.each(["0"])("prompts on the process terminal when CI=%j", async (ci) => {
		vi.stubEnv("CI", ci);
		stubTerminalFds();
		const { harness, stdin, stderr } = processTerminal();
		vi.spyOn(process, "stdin", "get").mockReturnValue(stdin);
		vi.spyOn(process, "stderr", "get").mockReturnValue(stderr);
		try {
			const confirmed = promptConfirmation("Drop the database?");
			while (!harness.screen().includes("Drop the database?")) {
				await setTimeout(5);
			}
			harness.keys("y", "enter");
			expect(await confirmed).toBe(true);
		} finally {
			vi.restoreAllMocks();
		}
	});

	it("prompts on an injected terminal even under CI", async () => {
		vi.stubEnv("CI", "true");
		const { screen: _screen, ...result } = await answer("y", "enter");
		expect(result).toEqual({ stdout: "dropped\n", stderr: "", exitCode: 0 });
	});

	it("defaults to No and fails without changing anything when declined", async () => {
		const { screen: _screen, ...result } = await answer("enter");
		expect(result).toEqual({
			stdout: "",
			stderr: "Error: Not confirmed: Drop the database? Nothing was changed.\n",
			exitCode: 1,
		});
	});

	it("treats Ctrl-C at the prompt as cancellation", async () => {
		const { screen: _screen, ...result } = await answer("ctrl+c");
		expect(result).toEqual({ stdout: "", stderr: "", exitCode: 130 });
	});

	it("offers --yes only on commands that use confirmation", async () => {
		const list = defineCommand("list", (cmd) => cmd.action(({ stdout }) => stdout("listed")));
		const scoped = new Crust("app").extend(confirmation(), jsonInput(), help()).add(drop, list);

		expect((await captureExecute(scoped, ["drop", "--help"])).stdout).toContain("--yes");
		expect((await captureExecute(scoped, ["list", "--help"])).stdout).not.toContain("--yes");
		const snapshot = await snapshotApp(scoped);
		const inputKeys = (path: "drop" | "list") =>
			Object.keys(
				commandInputSchema(defined(snapshot.subCommands[path], `the ${path} command`), [path])
					.properties,
			);
		expect(inputKeys("drop")).toContain("yes");
		expect(inputKeys("list")).not.toContain("yes");
		expect(await captureExecute(scoped, ["list", "--input", '{"yes":true}'])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown flag "--yes"\n',
			exitCode: 2,
		});
		expect(await captureExecute(scoped, ["list", "--yes"])).toEqual({
			stdout: "",
			stderr: 'Error: Unknown flag "--yes"\n',
			exitCode: 2,
		});
	});

	it("rejects a command that uses confirmation without extending confirmation()", async () => {
		// @ts-expect-error -- runtime regression deliberately exercises the preparation check.
		const unextended = new Crust("app").add(drop);
		const error = await snapshotApp(unextended).catch((error_: unknown) => error_);
		expect(error).toBeInstanceOf(CrustError);
		expect(error).toMatchObject({
			code: "DEFINITION",
			details: { subject: "extension", name: "crust:confirmation", reason: "missing-extension" },
		});
	});
});
