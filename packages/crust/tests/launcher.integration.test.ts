// On POSIX the generated npm launcher replaces itself with the platform binary
// (execve), so every signal and the exit status belong to the binary alone: no
// signal is dropped or delivered twice, with or without a controlling terminal.
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import type { DistributionTarget } from "../src/distribute.ts";
import { binaryFilename, generateLauncher } from "../src/launcher.ts";
import { BUN_TARGETS } from "../src/targets.ts";
import type { TargetInfo } from "../src/targets.ts";
import { isRunning } from "./bounded-process.ts";
import { defined, requireHostTarget } from "./helpers.ts";

function hostInterpreterNamesLibc(): boolean {
	try {
		const head = readFileSync("/proc/self/exe").subarray(0, 2048).toString("latin1");
		return head.includes("/ld-musl-") || head.includes("/ld-linux-");
	} catch {
		return false;
	}
}

const TIMEOUT = 10_000;
// The version of app the launchers are generated for; its platform packages carry it too.
const APP_VERSION = "1.0.0";

// Fake platform binary: logs synchronously so the log is complete once it exits.
// "trap" handles SIGINT/SIGTERM with a slow cleanup and exits 3; "plain" keeps the default actions.
const CHILD_SOURCE = `
const { appendFileSync } = require("node:fs");
const log = (line) => appendFileSync(process.env.LAUNCHER_TEST_LOG, line + "\\n");
if (process.argv[2] === "trap") {
	for (const signal of ["SIGINT", "SIGTERM"]) {
		process.on(signal, () => {
			log("got " + signal);
			setTimeout(() => {
				log("cleanup done");
				process.exit(3);
			}, 300);
		});
	}
}
setTimeout(() => process.exit(0), ${TIMEOUT});
log("ready " + process.pid);
`;

// Runs the launcher as a session leader on a fresh pty, so it has a controlling
// terminal, and writes stdin to the pty master: "\x03" is a real terminal Ctrl-C.
// Exits the way the launcher did.
const PTY_HOST = `
import os, pty, signal, sys
pid, master = pty.fork()
if pid == 0:
    os.execv(sys.argv[1], sys.argv[1:])
os.write(master, sys.stdin.buffer.read(1))
status = os.waitpid(pid, 0)[1]
if os.WIFSIGNALED(status):
    signal.signal(os.WTERMSIG(status), signal.SIG_DFL)
    os.kill(os.getpid(), os.WTERMSIG(status))
sys.exit(os.WEXITSTATUS(status))
`;
const hasPty =
	process.platform !== "win32" &&
	spawnSync("python3", ["-c", "import pty"], { timeout: TIMEOUT }).status === 0;

let tmpDir: string | undefined;

afterEach(() => {
	if (!tmpDir) {
		return;
	}
	const logPath = join(tmpDir, "child.log");
	const pid = existsSync(logPath) ? /^ready (\d+)$/m.exec(readFileSync(logPath, "utf8"))?.[1] : "";
	if (pid && isRunning(Number(pid))) {
		process.kill(Number(pid), "SIGKILL");
	}
	rmSync(tmpDir, { recursive: true, force: true });
	tmpDir = undefined;
});

/** Stages `root/bin/app.js` beside the host platform package in a fresh tmpDir, as `crust build` lays out `.crust/`. */
function stageLauncher(binarySource = `#!${process.execPath}\n${CHILD_SOURCE}`): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
	tmpDir = dir;
	const target = hostDistributionTarget(dir);
	mkdirSync(join(dir, "root", "bin"), { recursive: true });
	mkdirSync(join(dir, target.targetAlias, "bin"), { recursive: true });
	const launcherPath = join(dir, "root", "bin", "app.js");
	writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));
	writePlatformManifest(join(dir, target.targetAlias), target, APP_VERSION);
	const binaryPath = join(dir, target.targetAlias, "bin", binaryFilename("app", target));
	writeFileSync(binaryPath, binarySource);
	chmodSync(binaryPath, 0o755);
	return launcherPath;
}

function readLog(logPath: string): Array<string> {
	return existsSync(logPath) ? readFileSync(logPath, "utf8").trim().split("\n") : [];
}

/**
 * Runs the launcher in its own session (no controlling terminal), or under PTY_HOST
 * with `terminal`, signals it once the child is ready, and returns how it exited.
 */
async function runSignaled(
	mode: "trap" | "plain",
	deliver: (launcher: ChildProcess) => void,
	terminal = false,
) {
	const launcherArgs = [stageLauncher(), mode];
	const logPath = join(defined(tmpDir, "the directory stageLauncher made"), "child.log");
	const [command, args] = terminal
		? ["python3", ["-c", PTY_HOST, process.execPath, ...launcherArgs]]
		: [process.execPath, launcherArgs];
	const launcher = spawn(command, args, {
		// Its own session and process group: no controlling terminal, and a negative PID reaches the whole tree.
		detached: true,
		env: { ...process.env, LAUNCHER_TEST_LOG: logPath },
		stdio: [terminal ? "pipe" : "ignore", "ignore", "ignore"],
	});
	const exited = new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
		launcher.once("exit", (code, signal) => resolve([code, signal]));
		launcher.once("error", reject);
	});
	const timer = setTimeout(() => {
		try {
			process.kill(-defined(launcher.pid, "the launcher's PID"), "SIGKILL");
		} catch {
			// The group already exited.
		}
	}, TIMEOUT);
	try {
		const deadline = Date.now() + TIMEOUT;
		while (!readLog(logPath)[0]?.startsWith("ready ")) {
			if (Date.now() > deadline) {
				throw new Error("The platform binary never started.");
			}
			await new Promise((resolve) => {
				setTimeout(resolve, 20);
			});
		}
		deliver(launcher);
		const [exitCode, signal] = await exited;
		// The child wrote its log before exiting, so this is everything it did before the launcher exited.
		return { exitCode, signal, log: readLog(logPath).slice(1) };
	} finally {
		clearTimeout(timer);
	}
}

describe.skipIf(process.platform === "win32")("generated npm launcher signals", () => {
	it(
		"forwards SIGTERM sent to the launcher PID and exits with the child's code",
		async () => {
			const result = await runSignaled("trap", ({ pid }) =>
				process.kill(defined(pid, "the launcher's PID"), "SIGTERM"),
			);
			expect(result).toEqual({ exitCode: 3, signal: null, log: ["got SIGTERM", "cleanup done"] });
		},
		TIMEOUT * 2,
	);

	it(
		"forwards SIGINT sent to the launcher PID when no terminal is attached",
		async () => {
			const result = await runSignaled("trap", ({ pid }) =>
				process.kill(defined(pid, "the launcher's PID"), "SIGINT"),
			);
			expect(result).toEqual({ exitCode: 3, signal: null, log: ["got SIGINT", "cleanup done"] });
		},
		TIMEOUT * 2,
	);

	it.skipIf(!hasPty)(
		"leaves terminal Ctrl-C to the child and waits for its cleanup",
		async () => {
			const result = await runSignaled(
				"trap",
				({ stdin }) => defined(stdin, "the launcher's stdin").write("\u0003"),
				true,
			);
			// Exactly one SIGINT: a forwarded duplicate would force-quit a Crust CLI.
			expect(result).toEqual({ exitCode: 3, signal: null, log: ["got SIGINT", "cleanup done"] });
		},
		TIMEOUT * 2,
	);

	it(
		"replaces itself with the platform binary and ends by its terminating signal",
		async () => {
			let samePid = false;
			const result = await runSignaled("plain", (launcher) => {
				samePid =
					readLog(join(defined(tmpDir, "the directory stageLauncher made"), "child.log"))[0] ===
					`ready ${launcher.pid}`;
				process.kill(defined(launcher.pid, "the launcher's PID"), "SIGTERM");
			});
			expect(samePid).toBe(true);
			expect(result).toEqual({ exitCode: null, signal: "SIGTERM", log: [] });
		},
		TIMEOUT * 2,
	);

	it(
		"delivers a SIGINT sent to the whole process group once when no terminal is attached",
		async () => {
			const result = await runSignaled("trap", ({ pid }) =>
				process.kill(-defined(pid, "the launcher's PID"), "SIGINT"),
			);
			expect(result).toEqual({ exitCode: 3, signal: null, log: ["got SIGINT", "cleanup done"] });
		},
		TIMEOUT * 2,
	);

	it.skipIf(!hasPty || spawnSync("pgrep", ["-V"]).error !== undefined)(
		"delivers a SIGINT sent to the launcher PID inside a terminal",
		async () => {
			const result = await runSignaled(
				"trap",
				({ pid: host, stdin }) => {
					// The process PTY_HOST started: the launcher, which execve made the binary.
					const launcher = spawnSync("pgrep", ["-P", String(host)], { encoding: "utf8" });
					process.kill(Number(launcher.stdout.trim()), "SIGINT");
					// PTY_HOST waits for one stdin byte before it reaps the launcher.
					defined(stdin, "the launcher's stdin").end();
				},
				true,
			);
			expect(result).toEqual({ exitCode: 3, signal: null, log: ["got SIGINT", "cleanup done"] });
		},
		TIMEOUT * 2,
	);

	it.skipIf(!hasPty)("hands the binary blocking stdio", () => {
		// Importing node:process in the launcher would leave these O_NONBLOCK after execve.
		const launcher = stageLauncher(
			`#!/usr/bin/env python3
import fcntl, os
flags = [fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_NONBLOCK for fd in (0, 1, 2)]
open(os.environ["LAUNCHER_TEST_LOG"], "a").write("nonblocking " + ",".join("1" if f else "0" for f in flags) + "\\n")
`,
		);
		const logPath = join(defined(tmpDir, "the directory stageLauncher made"), "child.log");
		const result = spawnSync(process.execPath, [launcher], {
			env: { ...process.env, LAUNCHER_TEST_LOG: logPath },
			stdio: "pipe",
			timeout: TIMEOUT,
		});
		expect(result.status).toBe(0);
		expect(readLog(logPath)).toEqual(["nonblocking 0,0,0"]);
	});

	it("preserves the environment when execve defaults to an empty environment", () => {
		const launcher = stageLauncher(
			`#!${process.execPath}\nconsole.log(JSON.stringify(process.env));`,
		);
		const env = {
			PATH: defined(process.env.PATH, "PATH in the environment"),
			LAUNCHER_TEST_VALUE: "value with spaces=kept",
			LAUNCHER_TEST_EMPTY: "",
		};
		// Reproduce early execve defaults (e.g. Node 24.0.0) on newer test hosts too.
		const result = spawnSync(
			process.execPath,
			[
				"--import",
				"data:text/javascript,const execve = process.execve; process.execve = (file, args, env = {}) => execve(file, args, env);",
				launcher,
			],
			{ env, encoding: "utf8", timeout: TIMEOUT },
		);
		expect(result.status).toBe(0);
		// A subset: some Node builds (e.g. Nix wrappers) add variables of their own.
		expect(JSON.parse(result.stdout)).toMatchObject(env);
	});

	// A diagnostic report costs milliseconds on every start; Node's ELF interpreter names its libc.
	// Hosts where that read finds no interpreter (static Node, no readable /proc) take the fallback.
	it.skipIf(process.platform !== "linux" || !hostInterpreterNamesLibc())(
		"picks the Linux binary without building a diagnostic report",
		() => {
			const launcher = stageLauncher(`#!${process.execPath}\nconsole.log("ran");`);
			const result = spawnSync(
				process.execPath,
				[
					"--import",
					'data:text/javascript,process.report.getReport = () => { console.error("getReport called"); process.exit(9); };',
					launcher,
				],
				{ encoding: "utf8", timeout: TIMEOUT },
			);
			expect(result.stderr).not.toContain("getReport called");
			expect(result.stdout).toBe("ran\n");
			expect(result.status).toBe(0);
		},
	);

	it.each(["getBuiltinModule", "execve"])(
		"tells users of a Node.js without %s which version it needs",
		(api) => {
			const result = spawnSync(
				process.execPath,
				["--import", `data:text/javascript,delete process.${api}`, stageLauncher()],
				{ encoding: "utf8", timeout: TIMEOUT },
			);
			expect(result.status).toBe(1);
			expect(result.stderr).toContain("[app] Requires Node.js >=24");
		},
	);
});

describe.skipIf(process.platform === "win32")("generated npm launcher platform package", () => {
	it("starts the root package's own nested platform package before a hoisted one", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		// npm nests a dependency when another version holds the hoisted place.
		const rootPackage = join(dir, "node_modules", "app");
		writeBinary(join(dir, "node_modules", target.packageName), target, "hoisted");
		writeBinary(join(rootPackage, "node_modules", target.packageName), target, "nested");
		mkdirSync(join(rootPackage, "bin"), { recursive: true });
		const launcherPath = join(rootPackage, "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			timeout: TIMEOUT,
		});
		expect(status).toBe(0);
		// The hoisted one belongs to whatever version took that place, which may be another.
		expect(stdout.trim()).toBe("nested");
	});

	it("starts a platform package hoisted above the root package's parent", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		// What npm 11 installs when another version of app holds node_modules/app:
		// node_modules/parent/node_modules/app, and its platform package at the top.
		const rootPackage = join(dir, "node_modules", "parent", "node_modules", "app");
		writeBinary(join(dir, "node_modules", target.packageName), target, "hoisted");
		mkdirSync(join(rootPackage, "bin"), { recursive: true });
		const launcherPath = join(rootPackage, "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, stderr, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			timeout: TIMEOUT,
		});
		expect(stderr).toBe("");
		expect(status).toBe(0);
		expect(stdout.trim()).toBe("hoisted");
	});

	it("does not start a platform package from Node's global folders", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		// require.resolve also searches $HOME/.node_modules, which no install put there.
		const home = join(dir, "home");
		writeBinary(join(home, ".node_modules", target.packageName), target, "global");
		const rootPackage = join(dir, "project", "node_modules", "app");
		mkdirSync(join(rootPackage, "bin"), { recursive: true });
		const launcherPath = join(rootPackage, "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, stderr, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			env: { ...process.env, HOME: home, USERPROFILE: home, NODE_PATH: "" },
			timeout: TIMEOUT,
		});
		expect(stdout).toBe("");
		expect(stderr).toContain("[app] Missing platform package");
		expect(status).toBe(1);
	});

	it("starts the staged platform package before one installed above the stage", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		const stage = join(dir, ".crust");
		writeBinary(join(dir, "node_modules", target.packageName), target, "installed");
		writeBinary(join(stage, target.targetAlias), target, "staged");
		mkdirSync(join(stage, "root", "bin"), { recursive: true });
		const launcherPath = join(stage, "root", "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			timeout: TIMEOUT,
		});
		expect(status).toBe(0);
		expect(stdout.trim()).toBe("staged");
	});

	it("skips a nearer platform package of another version and starts this version's higher up", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		const parentModules = join(dir, "node_modules", "parent", "node_modules");
		const rootPackage = join(parentModules, "app");
		writeBinary(join(parentModules, target.packageName), target, "other version", "0.9.0");
		writeBinary(join(dir, "node_modules", target.packageName), target, "this version");
		mkdirSync(join(rootPackage, "bin"), { recursive: true });
		const launcherPath = join(rootPackage, "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, stderr, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			timeout: TIMEOUT,
		});
		expect(stderr).toBe("");
		expect(status).toBe(0);
		expect(stdout.trim()).toBe("this version");
	});

	it("skips a nearer package of this version under another name and starts the matching one higher up", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		const parentModules = join(dir, "node_modules", "parent", "node_modules");
		const rootPackage = join(parentModules, "app");
		const beside = join(parentModules, target.packagePathSegment);
		writeBinary(beside, target, "other package");
		writeFileSync(
			join(beside, "package.json"),
			JSON.stringify({ name: "other-package", version: APP_VERSION }),
		);
		writeBinary(join(dir, "node_modules", target.packageName), target, "this package");
		mkdirSync(join(rootPackage, "bin"), { recursive: true });
		const launcherPath = join(rootPackage, "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, stderr, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			timeout: TIMEOUT,
		});
		expect(stderr).toBe("");
		expect(status).toBe(0);
		expect(stdout.trim()).toBe("this package");
	});

	it("names the version it needs when every platform package found is another version", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-launcher-test-"));
		tmpDir = dir;
		const target = hostDistributionTarget(dir);
		const rootPackage = join(dir, "node_modules", "app");
		writeBinary(join(rootPackage, "node_modules", target.packageName), target, "nested", "0.9.0");
		writeBinary(join(dir, "node_modules", target.packageName), target, "hoisted", "2.0.0");
		mkdirSync(join(rootPackage, "bin"), { recursive: true });
		const launcherPath = join(rootPackage, "bin", "app.js");
		writeFileSync(launcherPath, generateLauncher("app", APP_VERSION, [target]));

		const { stdout, stderr, status } = spawnSync(process.execPath, [launcherPath], {
			encoding: "utf8",
			timeout: TIMEOUT,
		});
		expect(stdout).toBe("");
		expect(stderr).toContain(
			`[app] Missing platform package ${target.packageName}@${APP_VERSION} for ${target.platformKey}`,
		);
		expect(status).toBe(1);
	});
});

/** The host's target as the launcher sees it, with the platform package named `app-<alias>`. */
function hostDistributionTarget(dir: string): DistributionTarget {
	const bunTarget = requireHostTarget();
	const info: TargetInfo = BUN_TARGETS.info[bunTarget];
	const target: DistributionTarget = {
		target: bunTarget,
		platformKey: info.platformKey,
		targetAlias: info.alias,
		packageName: `app-${info.alias}`,
		packagePathSegment: `app-${info.alias}`,
		packageDir: join(dir, info.alias),
		os: info.os,
		cpu: info.cpu,
	};
	if (info.libc) {
		target.libc = info.libc;
	}
	return target;
}

function writePlatformManifest(packageDir: string, target: DistributionTarget, version: string) {
	mkdirSync(packageDir, { recursive: true });
	writeFileSync(
		join(packageDir, "package.json"),
		JSON.stringify({ name: target.packageName, version }),
	);
}

/** Writes the platform package of app `version` in `packageDir`, its `app` binary printing `name`. */
function writeBinary(
	packageDir: string,
	target: DistributionTarget,
	name: string,
	version = APP_VERSION,
): void {
	writePlatformManifest(packageDir, target, version);
	mkdirSync(join(packageDir, "bin"), { recursive: true });
	const path = join(packageDir, "bin", binaryFilename("app", target));
	writeFileSync(path, `#!${process.execPath}\nconsole.log(${JSON.stringify(name)});\n`);
	chmodSync(path, 0o755);
}
