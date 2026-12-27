import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isTerminal } from "@crustjs/utils/terminal";
import { defineCommand } from "crustjs";
import { help } from "crustjs/extensions";
import { captureExecute } from "crustjs/testing";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { usageTelemetry } from "../src/telemetry.ts";

vi.mock("@crustjs/utils/terminal", { spy: true });

const app = defineCommand("crust")
	.extend(usageTelemetry("0.15.1"), help())
	.add(
		defineCommand("build")
			.args({ name: "project", type: "string" })
			.action(() => "ok"),
		defineCommand("publish").action(() => {
			throw new Error("private error");
		}),
	);
const build = () => captureExecute(app, ["build", "private-project"]);
const send = vi.fn<typeof fetch>();
const argv = process.argv;
let home: string;

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "crust-usage-"));
	for (const key of ["XDG_CONFIG_HOME", "XDG_STATE_HOME", "APPDATA", "LOCALAPPDATA"]) {
		vi.stubEnv(key, home);
	}
	for (const key of ["CI", "DO_NOT_TRACK", "CRUST_TELEMETRY", "CRUST_TELEMETRY_DEBUG"]) {
		vi.stubEnv(key, undefined);
	}
	vi.stubGlobal("fetch", send.mockReset().mockRejectedValue(new Error("offline")));
	vi.mocked(isTerminal).mockReturnValue(true);
	process.argv = ["node", "crust", "build"];
});

afterEach(() => {
	process.argv = argv;
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	rmSync(home, { recursive: true, force: true });
});

it("discloses before sending, excludes input and preserves the outcome offline", async () => {
	const output = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	await build();
	expect(output).toHaveBeenCalledWith(expect.stringContaining("crust telemetry disable"));
	expect(send).not.toHaveBeenCalled();
	expect((await build()).exitCode).toBe(0);
	expect(send).toHaveBeenCalledExactlyOnceWith(
		"https://crustjs.com/api/telemetry",
		expect.objectContaining({
			body: JSON.stringify({
				event: "command_finished",
				command: "build",
				version: "0.15.1",
				outcome: "completed",
				duration: "<1s",
			}),
			redirect: "error",
		}),
	);
	await captureExecute(app, ["build", "--help"]);
	expect(send).toHaveBeenCalledTimes(1);
	await captureExecute(app, ["telemetry", "disable"]);
	await build();
	await captureExecute(app, ["telemetry", "enable"]);
	vi.stubEnv("CRUST_TELEMETRY", "0");
	await build();
	vi.stubEnv("CRUST_TELEMETRY", "1");
	vi.stubEnv("DO_NOT_TRACK", "1");
	await build();
	expect(send).toHaveBeenCalledTimes(1);
});

it("does not disclose on help or include exception text in failure events", async () => {
	const output = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	await captureExecute(app, ["build", "--help"]);
	expect(output).not.toHaveBeenCalled();
	await build();
	expect(send).not.toHaveBeenCalled();
	expect((await captureExecute(app, ["publish"])).exitCode).not.toBe(0);
	expect(send).toHaveBeenCalledTimes(1);
	const body = send.mock.calls[0]?.[1]?.body;
	expect(body).toContain('"outcome":"failed"');
	expect(body).not.toContain("private error");
});

it("does not use automated runs as notice, and debug prints without sending", async () => {
	const output = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	vi.stubEnv("CI", "true");
	await build();
	vi.stubEnv("CI", undefined);
	vi.mocked(isTerminal).mockReturnValue(false);
	await build();
	vi.mocked(isTerminal).mockReturnValue(true);
	process.argv.push("--json");
	await build();
	process.argv.pop();
	expect(output).not.toHaveBeenCalled();
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", "1");
	await build();
	expect(output).toHaveBeenCalledWith(expect.stringContaining("command_finished"));
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", undefined);
	await build();
	expect(output).toHaveBeenCalledWith(expect.stringContaining("crust telemetry disable"));
	expect(send).not.toHaveBeenCalled();
});
