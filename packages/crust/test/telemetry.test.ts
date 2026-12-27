import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isTerminal } from "@crustjs/utils/terminal";
import { defineCommand } from "crustjs";
import { help, json } from "crustjs/extensions";
import { captureExecute } from "crustjs/testing";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { postTelemetry } from "../src/telemetry-request.ts";
import { usageTelemetry } from "../src/telemetry.ts";

vi.mock("@crustjs/utils/terminal", { spy: true });
vi.mock("../src/telemetry-request.ts");

const app = defineCommand("crust")
	.extend(json(), usageTelemetry("0.15.1"), help())
	.add(
		defineCommand("build")
			.args({ name: "project", type: "string" })
			.action(() => "ok"),
		defineCommand("publish").action(() => {
			throw new Error("private error");
		}),
	);
const build = () => captureExecute(app, ["build", "private-project"]);
const send = vi.mocked(postTelemetry);
let home: string;

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "crust-usage-"));
	for (const key of ["XDG_CONFIG_HOME", "XDG_STATE_HOME", "APPDATA", "LOCALAPPDATA"]) {
		vi.stubEnv(key, home);
	}
	for (const key of ["CI", "DO_NOT_TRACK", "CRUST_TELEMETRY", "CRUST_TELEMETRY_DEBUG"]) {
		vi.stubEnv(key, undefined);
	}
	send.mockReset().mockRejectedValue(new Error("offline"));
	vi.mocked(isTerminal).mockReturnValue(true);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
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
		JSON.stringify({
			event: "command_finished",
			command: "build",
			version: "0.15.1",
			outcome: "completed",
			duration: "<1s",
		}),
		expect.any(AbortSignal),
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
	const body = send.mock.calls[0]?.[1];
	expect(body).toContain('"outcome":"failed"');
	expect(body).not.toContain("private error");
});

const stalls = "setGlobalProxyFromEnv" in http ? ["direct", "proxy", "tunnel"] : ["direct"];

it.each(stalls)(
	"releases the process on a stalled %s connection",
	(mode) => {
		const child = spawnSync(
			process.execPath,
			[join(import.meta.dirname, "fixtures/telemetry-stall.ts"), mode],
			{
				encoding: "utf8",
				env: { ...process.env, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" },
				timeout: 4000,
			},
		);
		expect(child.error).toBeUndefined();
		expect(child.status, child.stderr).toBe(0);
		expect(child.stdout.trim()).toBe(mode);
	},
	10_000,
);

it("does not use automated runs as notice, and debug prints without sending", async () => {
	const output = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	vi.stubEnv("CI", "true");
	await build();
	vi.stubEnv("CI", undefined);
	vi.mocked(isTerminal).mockReturnValue(false);
	await build();
	vi.mocked(isTerminal).mockReturnValue(true);
	await captureExecute(app, ["build", "private-project", "--json"]);
	expect(output).not.toHaveBeenCalled();
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", "1");
	await captureExecute(app, ["build", "--", "--json"]);
	expect(output).toHaveBeenCalledWith(expect.stringContaining("command_finished"));
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", undefined);
	await build();
	expect(output).toHaveBeenCalledWith(expect.stringContaining("crust telemetry disable"));
	expect(send).not.toHaveBeenCalled();
});
