import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

import { stateDir } from "@crustjs/store";
import { parseJsonText } from "@crustjs/utils/json";
import { defineCommand, execute } from "crustjs";
import { help, json } from "crustjs/extensions";
import { captureExecute } from "crustjs/testing";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { buildCommand } from "../src/commands/build.ts";
import { publishCommand } from "../src/commands/publish.ts";
import { postTelemetry } from "../src/telemetry-request.ts";
import { measureCommand, usageTelemetry } from "../src/telemetry.ts";
import { claimMonth } from "../src/usage.ts";
import { defined } from "./support/helpers.ts";

vi.mock("../src/telemetry-request.ts");

const app = defineCommand("crust")
	.extend(json(), usageTelemetry("0.15.1"), help())
	.add(
		defineCommand("build")
			.args({ name: "project", type: "string" })
			.action(() => "ok"),
	);
const tty = { isTTY: true } as const;
const build = () => captureExecute(app, ["build", "private-project"], tty);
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
	// Isolate command payload tests from local monthly activity and disclosure.
	vi.stubEnv("CI", "true");
	send.mockReset().mockRejectedValue(new Error("offline"));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(home, { recursive: true, force: true });
});

it("reports on the first run with disclosure, excludes input and preserves the outcome offline", async () => {
	vi.stubEnv("CI", undefined);
	const helpResult = await captureExecute(app, ["build", "--help"], tty);
	expect(helpResult.exitCode).toBe(0);
	expect(helpResult.stderr).toBe("");
	expect(send).not.toHaveBeenCalled();

	// A previous create-crust release may already have claimed the shared marker.
	const dir = stateDir("crust");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(
		join(dir, "telemetry-activity.json"),
		JSON.stringify({ lastReportedMonth: new Date().toISOString().slice(0, 7) }),
		{ mode: 0o600 },
	);
	const notice = (await build()).stderr;
	expect(notice).toBe(
		"Crust collects anonymous usage data to improve the CLI.\n\n" +
			"Opt out: npx @crustjs/cli telemetry disable or set CRUST_TELEMETRY=0\n" +
			"Learn more: https://crustjs.com/docs/modules/crust#telemetry\n",
	);
	expect(send).toHaveBeenCalledTimes(2);
	expect(parseJsonText(defined(send.mock.calls[1], "monthly activity")[1])).toEqual({
		event: "monthly_active_installation",
		version: "0.15.1",
	});
	expect(send).toHaveBeenCalledWith(
		"https://crustjs.com/api/telemetry",
		expect.any(String),
		expect.any(AbortSignal),
	);
	expect(parseJsonText(defined(send.mock.calls[0], "delivery")[1])).toEqual({
		event: "command_finished",
		ci: false,
		command: "build",
		version: "0.15.1",
		outcome: "completed",
		duration_ms: expect.any(Number),
		arch: ["arm64", "x64", "arm", "ia32", "riscv64"].includes(process.arch)
			? process.arch
			: "other",
		host_runtime: "node",
		host_runtime_version: process.versions.node.split(/[-+]/)[0],
		os: ["darwin", "linux", "win32"].includes(process.platform) ? process.platform : "other",
	});
	expect((await build()).stderr).toBe("");
	expect(send).toHaveBeenCalledTimes(3);
	await captureExecute(app, ["telemetry", "disable"]);
	await build();
	await captureExecute(app, ["telemetry", "enable"]);
	vi.stubEnv("CRUST_TELEMETRY", "0");
	await build();
	vi.stubEnv("CRUST_TELEMETRY", "1");
	vi.stubEnv("DO_NOT_TRACK", "1");
	await build();
	expect(send).toHaveBeenCalledTimes(3);
});

it("still sends after disclosure if the notice cannot be saved", async () => {
	vi.stubEnv("CI", undefined);
	mkdirSync(join(stateDir("crust"), "telemetry-notice-v6.json"), { recursive: true, mode: 0o700 });
	expect((await build()).stderr).toContain("@crustjs/cli telemetry disable");
	expect(send.mock.calls[0]?.[1]).toContain("command_finished");
	expect((await build()).stderr).toContain("@crustjs/cli telemetry disable");
});

it("recovers the monthly marker after its writer exits while holding the lock", async () => {
	const path = join(stateDir("crust"), "telemetry-cli-activity.json");
	const writer = spawnSync(
		process.execPath,
		[
			"--input-type=module",
			"-e",
			`import { withLock } from "@crustjs/store";
		await withLock(process.argv[1],async()=>process.exit(0));`,
			path,
		],
		{ cwd: join(import.meta.dirname, ".."), encoding: "utf8", timeout: 4000 },
	);
	expect(writer.status, writer.stderr).toBe(0);
	expect(statSync(path + ".lock").isFile()).toBe(true);
	expect(await claimMonth("2027-01", false, new AbortController().signal)).toBe(true);
});

it("claims one UTC month across concurrent calls without consuming a preview", async () => {
	const signal = new AbortController().signal;
	const claim = (month: string, preview = false) => claimMonth(month, preview, signal);
	expect(await claim("2026-12", true)).toBe(true);
	const claims = await Promise.allSettled(Array.from({ length: 8 }, () => claim("2026-12")));
	expect(claims.filter((result) => result.status === "fulfilled" && result.value)).toHaveLength(1);
	expect(await claim("2026-12")).toBe(false);
	expect(await claim("2027-01")).toBe(true);
	expect(await claim("2026-12")).toBe(false);
});

it("uses the resolved build mode only for the invocation that reached planning", async () => {
	const cli = defineCommand("crust").extend(usageTelemetry("0.15.1")).add(buildCommand);
	const cwd = join(home, "private-project");
	mkdirSync(join(cwd, "src"), { recursive: true });
	writeFileSync(join(cwd, "src/cli.ts"), "export {};");
	const manifest = join(cwd, "package.json");
	writeFileSync(
		manifest,
		JSON.stringify({
			name: "private-project",
			version: "1.0.0",
			devDependencies: { "@types/node": "^24" },
			crust: { artifact: "binary" },
		}),
	);
	// Fail after planning, with a CLI override and an inferred runtime.
	const result = await captureExecute(
		cli,
		["build", "--artifact", "package", "--no-typecheck", "--", "private-option"],
		{ ...tty, cwd },
	);
	expect(result.exitCode).not.toBe(0);
	const body = send.mock.calls[0]?.[1];
	expect(body).toContain('"runtime":"node"');
	expect(body).toContain('"artifact":"package"');
	expect(body).toContain('"runtime_source":"inferred"');
	expect(body).toContain('"entry_count":1');
	expect(body).toContain('"typecheck":false');
	expect(body).toContain('"validate":true');
	expect(body).toContain('"code_cache":true');
	expect(body).not.toContain("applied");
	expect(body).toContain('"failure_stage":"plan"');
	expect(body).not.toContain("failure_category");
	expect(body).toContain('"outcome":"failed"');
	expect(body).not.toContain("private");
	writeFileSync(manifest, "{}");
	expect((await captureExecute(cli, ["build"], { ...tty, cwd })).exitCode).not.toBe(0);
	expect(send).toHaveBeenCalledTimes(2);
	expect(send.mock.calls[1]?.[1]).not.toMatch(/"runtime"|"artifact"|entry_count/);
});

it.each(["node", "bun"] as const)(
	"counts cache fallback across %s package entries and uses the staged mode for a dry run",
	async (runtime) => {
		const cli = defineCommand("crust")
			.extend(usageTelemetry("0.15.1"))
			.add(buildCommand, publishCommand);
		const cwd = join(home, `multi-entry-${runtime}`);
		mkdirSync(cwd);
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({
				name: "example",
				version: "1.0.0",
				bin: { one: "one.ts", two: "two.ts" },
				crust: { runtime, artifact: "package", codeCache: true },
			}),
		);
		writeFileSync(join(cwd, "one.ts"), "console.log(1);");
		writeFileSync(join(cwd, "two.ts"), "export const value = 2; console.log(value);");
		const built = await captureExecute(cli, ["build", "--no-typecheck", "--no-validate"], {
			...tty,
			cwd,
		});
		expect(built.exitCode, built.stderr).toBe(0);
		const bin = join(cwd, ".crust", "root", "bin");
		const bytes = readdirSync(bin).reduce((sum, file) => sum + statSync(join(bin, file)).size, 0);
		const result = parseJsonText(defined(send.mock.calls[0], "build")[1]);
		expect(result).not.toHaveProperty("typecheck_duration_ms");
		expect(result).not.toHaveProperty("validation_duration_ms");
		expect(result).toMatchObject({
			compile_duration_ms: expect.any(Number),
			output_size_bytes: bytes,
			runtime_source: "explicit",
			entry_count: 2,
			code_cache: true,
			code_cache_applied: "some",
		});
		const published = await captureExecute(cli, ["publish", "--dry-run"], { ...tty, cwd });
		expect(published.exitCode, published.stderr).toBe(0);
		const event = parseJsonText(defined(send.mock.calls[1], "publish")[1]);
		expect(event).toMatchObject({
			command: "publish",
			dry_run: true,
			runtime,
			artifact: "package",
		});
		expect(event).not.toHaveProperty("entry_count");
	},
	30_000,
);

it("keeps elapsed phase times on failure and omits incomplete output sizes", async () => {
	const cli = defineCommand("crust").extend(usageTelemetry("0.15.1")).add(buildCommand);
	const cwd = join(home, "broken");
	mkdirSync(join(cwd, "src"), { recursive: true });
	writeFileSync(
		join(cwd, "package.json"),
		JSON.stringify({
			name: "broken",
			version: "1.0.0",
			crust: { artifact: "package" },
		}),
	);
	writeFileSync(join(cwd, "src/cli.ts"), "invalid syntax secret");
	for (const [phase, flags] of [
		["typecheck", []],
		["validation", ["--no-typecheck"]],
		["compile", ["--no-typecheck", "--no-validate"]],
	] as const) {
		const run = await captureExecute(cli, ["build", ...flags], { ...tty, cwd });
		expect(run.exitCode).not.toBe(0);
		const body = defined(send.mock.calls.at(-1), phase)[1];
		expect(parseJsonText(body)).toMatchObject({
			outcome: "failed",
			failure_stage: phase,
			[`${phase}_duration_ms`]: expect.any(Number),
		});
		expect(body).not.toMatch(/secret|broken|output_size_bytes/);
	}
}, 30_000);

it("does not blame successful validation for a subsequent staging error", async () => {
	const cli = defineCommand("crust").extend(usageTelemetry("0.15.1")).add(buildCommand);
	const cwd = join(home, "bad-exports");
	mkdirSync(join(cwd, "src"), { recursive: true });
	writeFileSync(
		join(cwd, "package.json"),
		JSON.stringify({
			name: "sample",
			version: "1.0.0",
			crust: { artifact: "package" },
			exports: "./unshipped.js",
		}),
	);
	const core = JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")));
	writeFileSync(
		join(cwd, "src/cli.ts"),
		`import { defineCommand, execute } from ${core}; await execute(defineCommand("sample").action(()=>{}));`,
	);
	const result = await captureExecute(cli, ["build", "--no-typecheck"], { ...tty, cwd });
	expect(result.stderr).toContain("not a staged file");
	expect(parseJsonText(defined(send.mock.calls[0], "delivery")[1])).toMatchObject({
		failure_stage: "stage",
		validation_duration_ms: expect.any(Number),
	});
}, 30_000);

it("only inspects an eligible failure and previews without sending", async () => {
	const inspect = vi.fn(async (_signal: AbortSignal) => ({
		code: "build",
		type: "TypeError",
		line: 2,
		column: 9,
	}));
	const cli = defineCommand("crust")
		.extend(usageTelemetry("0.15.1"))
		.add(
			defineCommand("build").action(({ signal }) => {
				measureCommand(signal).exception = inspect;
				throw new TypeError("local-only");
			}),
		);
	const fail = () => captureExecute(cli, ["build"], tty);
	vi.stubEnv("DO_NOT_TRACK", "1");
	await fail();
	expect(inspect).not.toHaveBeenCalled();
	vi.stubEnv("DO_NOT_TRACK", undefined);
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", "1");
	expect((await fail()).stderr).toContain('"exception":{"code":"build"');
	expect(send).not.toHaveBeenCalled();
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", undefined);
	inspect.mockRejectedValueOnce(new Error("diagnostic unavailable"));
	const result = await fail();
	expect(result.exitCode).toBe(1);
	expect(result.stderr).toContain("local-only");
	expect(send).toHaveBeenCalledOnce();
	expect(send.mock.calls[0]?.[1]).not.toMatch(/local-only|exception|diagnostic unavailable/);

	const started = Promise.withResolvers<AbortSignal>();
	inspect.mockImplementationOnce((signal) => {
		started.resolve(signal);
		return new Promise<never>((_, reject) => {
			signal.addEventListener("abort", () => reject(signal.reason));
		});
	});
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", "1");
	vi.useFakeTimers();
	try {
		const pending = fail();
		const signal = await started.promise;
		await vi.advanceTimersByTimeAsync(250);
		expect(signal.aborted).toBe(true);
		expect((await pending).stderr).not.toContain("command_finished");
		expect(send).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

it("reports cancellation separately without aborting delivery", async () => {
	const controller = new AbortController();
	const cli = defineCommand("crust")
		.extend(usageTelemetry("0.15.1"))
		.add(
			defineCommand("publish").action(({ signal }) => {
				controller.abort();
				signal.throwIfAborted();
			}),
		);
	const output = { isTTY: true, write() {} };
	const previous = process.exitCode;
	try {
		const code = await execute(cli, {
			argv: ["publish"],
			signal: controller.signal,
			io: { stdin: Object.assign(Readable.from([]), tty), stdout: output, stderr: output },
		});
		expect(code).toBe(130);
	} finally {
		process.exitCode = previous;
	}
	expect(send.mock.calls[0]?.[1]).toContain('"outcome":"cancelled"');
	expect(send.mock.calls[0]?.[2].aborted).toBe(false);
	expect(send.mock.calls[0]?.[1]).not.toContain("failure_");
});

it("aborts delivery and stops waiting for an unresponsive transport at 250 ms", async () => {
	const started = Promise.withResolvers<AbortSignal>();
	send.mockImplementationOnce((_url, _body, signal) => {
		started.resolve(signal);
		return new Promise<void>(() => {});
	});
	vi.useFakeTimers();
	try {
		const result = build();
		const signal = await started.promise;
		await vi.advanceTimersByTimeAsync(249);
		expect(signal.aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(signal.reason).toMatchObject({ name: "TimeoutError" });
		expect((await result).exitCode).toBe(0);
	} finally {
		vi.useRealTimers();
	}
});

it.each([process.execPath, "bun"])(
	"attributes staged CLI failures to the throwing function under %s",
	(runtime) => {
		const source = readFileSync(join(import.meta.dirname, "../.crust/root/bin/crust.js"), "utf8");
		mkdirSync(join(home, "src"));
		writeFileSync(join(home, "src/cli.ts"), "export {};");
		writeFileSync(
			join(home, "package.json"),
			JSON.stringify({
				name: "example",
				version: "0.1.0",
				crust: { runtime: "bun", artifact: "binary" },
			}),
		);
		// Bun reports a literal # in a path; Node escapes it in a file URL.
		const probe = join(home, "private#probe.mjs");
		// Only change the error constructor at a known validation site. This exercises
		// the real minifier, runtime stack, hook order and preview without sending a request.
		function preview(marker: string, constructor: string, ...args: Array<string>) {
			expect(source).toContain(marker);
			const bundle = source.replace(marker, marker.replace("throw Error", "throw " + constructor));
			// Throw inside the helper: Bun 1.4 attributes a returned Error to the caller that throws it.
			writeFileSync(probe, bundle + '\nfunction external(){throw new TypeError("private")}');
			const result = spawnSync(runtime, [probe, "build", ...args], {
				cwd: home,
				encoding: "utf8",
				timeout: 4000,
				env: { ...process.env, CRUST_TELEMETRY_DEBUG: "1", NO_UPDATE_NOTIFIER: "1" },
			});
			expect(result.status, result.stderr).toBe(1);
			const event = defined(
				result.stderr.split("\n").find((line) => line.startsWith("{")),
				"preview: " + result.stderr,
			);
			expect(event).not.toContain("private");
			return parseJsonText(event);
		}
		const plan = 'throw Error("--aot and --bytecode';
		expect(preview(plan, "new TypeError", "--aot", "--bytecode")).toMatchObject({
			exception: { code: "plan_build", type: "TypeError" },
		});
		expect(
			preview(
				"throw Error(`Arguments for tsc were given",
				"new TypeError",
				"--no-typecheck",
				"--",
				"private",
			),
		).toMatchObject({
			exception: { code: "build", type: "TypeError" },
		});
		expect(preview(plan, "external", "--aot", "--bytecode")).not.toHaveProperty("exception");
		expect(preview(plan, "Error", "--aot", "--bytecode")).not.toHaveProperty("exception");
		writeFileSync(
			join(home, "package.json"),
			JSON.stringify({ name: "example", version: "0.1.0", crust: { private: true } }),
		);
		expect(
			preview("throw Error(`Unknown package.json crust key", "new ReferenceError"),
		).toMatchObject({
			exception: { code: "config", type: "ReferenceError" },
		});
	},
	15_000,
);

const stalls =
	"setGlobalProxyFromEnv" in http ? ["direct", "proxy", "tunnel", "refused", "slow"] : ["direct"];

it.each(stalls)(
	"releases the process after a %s connection stalls or fails",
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

it("reports CI, pipes and JSON silently, without consuming the interactive disclosure", async () => {
	vi.stubEnv("CI", "true");
	expect((await build()).stderr).toBe("");
	expect(send).toHaveBeenCalledOnce();
	expect(send.mock.calls[0]?.[1]).toContain('"ci":true');
	vi.stubEnv("CI", undefined);
	expect((await captureExecute(app, ["build", "private-project"])).stderr).toBe("");
	expect((await captureExecute(app, ["build", "private-project", "--json"], tty)).stderr).toBe("");
	expect(send).toHaveBeenCalledTimes(4);
	send.mockClear();
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", "1");
	const preview = await captureExecute(app, ["build", "--", "--json"], tty);
	expect(preview.stderr).toContain("command_finished");
	expect(preview.stderr).toMatch(/"duration_ms":\d+[,}]/);
	vi.stubEnv("CRUST_TELEMETRY_DEBUG", undefined);
	expect(send).not.toHaveBeenCalled();
	expect((await build()).stderr).toContain("@crustjs/cli telemetry disable");
	expect(send).toHaveBeenCalledOnce();
});
