import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { closeSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { text } from "node:stream/consumers";

import { which } from "@crustjs/utils/process";
import { beforeAll, describe, expect, it } from "vite-plus/test";

import { defined, ensureDist } from "./helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// Default IO through a pipe — a payload larger than the 64 KiB pipe buffer must
// arrive intact even when the action exits the process right after writing, and must
// stay ordered with the user's own `console.log`. A consumer that closes stdout early
// cancels the run (exit 141); one that closes stderr is ignored. Bun flips
// fd 1 to non-blocking once anything touches `process.stdout` (a platform layer,
// a color library probing `isTTY`), so several cases probe it first.
// ────────────────────────────────────────────────────────────────────────────

const corePkg = resolve(import.meta.dirname, "..");
const LINE_LENGTH = 300_000;
// Tests run on Node; spawn Bun as a subject too.
const bunPath = which("bun");

/** The executable for a runtime under test. A host without Bun fails the tests that launch it and still runs the Node ones. */
function executable(runtime: string): string {
	return runtime === "bun" ? defined(bunPath, "bun on PATH") : runtime;
}

beforeAll(ensureDist);

const importCore = (entry: string) =>
	`import { Crust } from ${JSON.stringify(join(corePkg, entry))};\n`;

const LARGE_SOURCE = `${importCore("src/index.ts")}void process.stdout.isTTY;
await new Crust("pipe-cli")
	.action(({ stdout, stderr }) => {
		stdout("x".repeat(${LINE_LENGTH}));
		stderr("y".repeat(${LINE_LENGTH}));
	})
	.execute({ argv: [] });
`;

// Node consumes the built package (no TypeScript loader); Bun can as well.
const EARLY_CLOSE_SOURCE = `${importCore("dist/index.js")}await new Crust("pipe-cli")
	.action(async ({ stdout, stderr }) => {
		stdout("first");
		stderr("first");
		await new Promise((resolve) => setTimeout(resolve, 100));
		stdout("second");
		stderr("second");
	})
	.execute({ argv: [] });
`;

/** Closes the parent's end of `closed` after its first chunk, drains the other stream. */
async function runWithEarlyClose(runtime: string, closed: "stdout" | "stderr") {
	const proc = spawn(executable(runtime), ["--input-type=module", "--eval", EARLY_CLOSE_SOURCE], {
		stdio: ["ignore", "pipe", "pipe"],
		timeout: 5000,
	});
	const exited = once(proc, "close");
	await once(proc[closed], "data");
	proc[closed].destroy();
	const other = await text(proc[closed === "stdout" ? "stderr" : "stdout"]);
	const [exitCode] = await exited;
	return { exitCode, other };
}

const runtimes = ["bun", ...(which("node") ? ["node"] : [])];

// The fd writer and its guarantees apply outside Windows; Windows keeps the stream writer.
const fdWriter = process.platform !== "win32";

// The spawn timeout kills `bash`, not the writer in its pipeline: a regressed fixture must end itself.
const PIPELINE_DEADLINE = "setTimeout(() => process.exit(9), 4_000).unref();\n";

const run = (runtime: string, source: string) =>
	spawnSync(executable(runtime), ["--input-type=module", "--eval", source], {
		encoding: "utf8",
		timeout: 5000,
	});

describe("default IO", () => {
	it.runIf(fdWriter)(
		"keeps a large write ordered before a later console.log after stdout is probed (bun)",
		() => {
			const { stdout, status } = run(
				"bun",
				`${importCore("src/index.ts")}void process.stdout.isTTY;
await new Crust("pipe-cli")
	.action(({ stdout }) => {
		stdout("x".repeat(${LINE_LENGTH}));
		console.log("B");
	})
	.execute({ argv: [] });
`,
			);
			expect(status).toBe(0);
			expect(stdout.indexOf("B")).toBe(LINE_LENGTH + 1);
			expect(stdout).toBe(`${"x".repeat(LINE_LENGTH)}\nB\n`);
		},
	);

	it.runIf(fdWriter)(
		"never materializes process.stdout or process.stderr on a plain run (node)",
		() => {
			const { stdout, stderr, status } = run(
				"node",
				`import { writeSync } from "node:fs";
const touched = [];
for (const name of ["stdout", "stderr"]) {
	const { get, enumerable } = Object.getOwnPropertyDescriptor(process, name);
	Object.defineProperty(process, name, {
		configurable: true,
		enumerable,
		get() {
			touched.push(name);
			return get.call(process);
		},
	});
}
const { Crust } = await import(${JSON.stringify(join(corePkg, "dist/index.js"))});
await new Crust("pipe-cli")
	.action(({ stdout, stderr }) => {
		stdout("out");
		stderr("err");
	})
	.execute({ argv: [] });
writeSync(1, JSON.stringify(touched));
`,
			);
			expect(stderr).toBe("err\n");
			expect(stdout).toBe("out\n[]");
			expect(status).toBe(0);
		},
	);

	it("delivers output larger than the pipe buffer to a piped parent", () => {
		const {
			stdout,
			stderr,
			status: exitCode,
		} = spawnSync(executable("bun"), ["--input-type=module", "--eval", LARGE_SOURCE], {
			encoding: "utf8",
			timeout: 5000,
		});
		expect(exitCode).toBe(0);
		expect(stdout).toBe(`${"x".repeat(LINE_LENGTH)}\n`);
		expect(stderr).toBe(`${"y".repeat(LINE_LENGTH)}\n`);
	});

	for (const runtime of runtimes) {
		it.runIf(fdWriter)(
			`delivers a large write before an immediate process.exit() (${runtime})`,
			() => {
				const { stdout, stderr, status } = run(
					runtime,
					`${importCore("dist/index.js")}void process.stdout.isTTY;
await new Crust("pipe-cli")
	.action(({ stdout, stderr }) => {
		stdout("x".repeat(${LINE_LENGTH}));
		stderr("y".repeat(${LINE_LENGTH}));
		process.exit(0);
	})
	.execute({ argv: [] });
`,
				);
				expect(status).toBe(0);
				expect(stdout.length).toBe(LINE_LENGTH + 1);
				expect(stderr.length).toBe(LINE_LENGTH + 1);
				expect(stdout).toBe(`${"x".repeat(LINE_LENGTH)}\n`);
				expect(stderr).toBe(`${"y".repeat(LINE_LENGTH)}\n`);
			},
		);

		it(`survives a consumer closing stderr early (${runtime})`, async () => {
			const { exitCode, other } = await runWithEarlyClose(runtime, "stderr");
			expect(exitCode).toBe(0);
			expect(other).toBe("first\nsecond\n");
		});

		it.runIf(fdWriter)(
			`stops a streaming action piped to head -1 and aborts its signal (${runtime})`,
			() => {
				const source = `${importCore("dist/index.js")}${PIPELINE_DEADLINE}await new Crust("follow")
	.action(async ({ stdout, signal }) => {
		try {
			for (let n = 0; !signal.aborted; n++) {
				stdout(\`line \${n}\`);
				await new Promise((resolve) => setTimeout(resolve, 1));
			}
		} finally {
			console.error(\`cause \${signal.reason?.cause}\`);
		}
	})
	.execute({ argv: [] });
`;
				const { stdout, stderr, status } = spawnSync(
					"bash",
					[
						"-c",
						'"$0" --input-type=module --eval "$1" | head -1; echo "${PIPESTATUS[*]}"',
						executable(runtime),
						source,
					],
					{ encoding: "utf8", timeout: 5000 },
				);
				expect({ stdout, stderr, status }).toEqual({
					stdout: "line 0\n141 0\n",
					stderr: "cause SIGPIPE\n",
					status: 0,
				});
			},
		);

		it.runIf(fdWriter)(
			`dies by a SIGINT that arrives right after stdout closed (${runtime})`,
			() => {
				const source = `${importCore("dist/index.js")}${PIPELINE_DEADLINE}await new Crust("follow")
	.action(async ({ stdout }) => {
		const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		for (;;) {
			try {
				stdout("x");
			} catch {
				break;
			}
			await sleep(5);
		}
		process.kill(process.pid, "SIGINT");
		await sleep(500);
	})
	.execute({ argv: [] });
`;
				const { stdout, status } = spawnSync(
					"bash",
					[
						"-c",
						'"$0" --input-type=module --eval "$1" | true; echo "${PIPESTATUS[*]}"',
						executable(runtime),
						source,
					],
					{ encoding: "utf8", timeout: 5000 },
				);
				expect({ stdout, status }).toEqual({ stdout: "130 0\n", status: 0 });
			},
		);

		it.runIf(fdWriter)(
			`keeps an in-process host alive through a SIGINT after stdout closed (${runtime})`,
			() => {
				const source = `${importCore("dist/index.js")}${PIPELINE_DEADLINE}const code = await new Crust("follow")
	.action(async ({ stdout }) => {
		const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		for (;;) {
			try {
				stdout("x");
			} catch {
				break;
			}
			await sleep(5);
		}
		process.kill(process.pid, "SIGINT");
		await sleep(500);
	})
	.execute({ argv: [], io: { stderr: { write: (chunk) => process.stderr.write(chunk) } } });
console.error(\`resolved \${code}\`);
process.exitCode = 0;
`;
				const { stdout, stderr, status } = spawnSync(
					"bash",
					[
						"-c",
						'"$0" --input-type=module --eval "$1" | true; echo "${PIPESTATUS[*]}"',
						executable(runtime),
						source,
					],
					{ encoding: "utf8", timeout: 5000 },
				);
				expect({ stdout, stderr, status }).toEqual({
					stdout: "0 0\n",
					stderr: "resolved 141\n",
					status: 0,
				});
			},
		);

		it(`reads piped stdin and answers for the process's pipes (${runtime})`, () => {
			const source = `${importCore("dist/index.js")}await new Crust("cat")
	.action(async ({ stdin, stdout, stderr }) => {
		stderr(\`\${stdin.isTTY} \${stdout.isTTY} \${stdout.columns}\`);
		stdout.write(new TextEncoder().encode(await stdin.text()));
	})
	.execute({ argv: [] });
`;
			const { stdout, stderr, status } = spawnSync(
				executable(runtime),
				["--input-type=module", "--eval", source],
				{ input: "a\0b\0", encoding: "utf8", timeout: 5000 },
			);
			expect({ stdout, stderr, status }).toEqual({
				stdout: "a\0b\0",
				stderr: "false false undefined\n",
				status: 0,
			});
		});

		it(`exits after the action stops reading stdin that stays open (${runtime})`, async () => {
			const source = `${importCore("dist/index.js")}await new Crust("head")
	.action(async ({ stdin, stdout }) => {
		for await (const chunk of stdin.stream()) {
			stdout.write(chunk);
			break;
		}
	})
	.execute({ argv: [] });
`;
			const proc = spawn(executable(runtime), ["--input-type=module", "--eval", source], {
				stdio: ["pipe", "pipe", "inherit"],
				timeout: 5000,
			});
			const stdout = text(proc.stdout);
			proc.stdin.write("a\n");
			// stdin stays open: the process must exit on its own once the action returns.
			const [code, signal] = await once(proc, "close");
			proc.stdin.destroy();
			expect({ stdout: await stdout, code, signal }).toEqual({
				stdout: "a\n",
				code: 0,
				signal: null,
			});
		});

		it.runIf(fdWriter)(
			`stops waiting on stdin at Ctrl-C and dies by SIGINT (${runtime})`,
			async () => {
				const source = `${importCore("dist/index.js")}await new Crust("cat")
	.action(async ({ stdin, stderr }) => {
		const text = stdin.text();
		process.kill(process.pid, "SIGINT");
		try {
			await text;
		} catch (error) {
			stderr(\`\${error.name} \${error.cause}\`);
			throw error;
		}
	})
	.execute({ argv: [] });
`;
				// stdin stays open: the read ends only by cancellation.
				const proc = spawn(executable(runtime), ["--input-type=module", "--eval", source], {
					stdio: ["pipe", "ignore", "pipe"],
					timeout: 5000,
				});
				const stderr = text(proc.stderr);
				const [code, signal] = await once(proc, "close");
				proc.stdin.destroy();
				expect({ stderr: await stderr, code, signal }).toEqual({
					stderr: "AbortError SIGINT\n",
					code: null,
					signal: "SIGINT",
				});
			},
		);

		it.runIf(process.platform === "linux")(
			`fails with the system error and exit 1 on a full disk (${runtime})`,
			() => {
				const full = openSync("/dev/full", "w");
				try {
					const { stderr, status } = spawnSync(
						executable(runtime),
						["--input-type=module", "--eval", EARLY_CLOSE_SOURCE],
						{ stdio: ["ignore", full, "pipe"], encoding: "utf8", timeout: 5000 },
					);
					expect({ stderr, status }).toEqual({
						stderr: "Error: ENOSPC: no space left on device, write\n",
						status: 1,
					});
				} finally {
					closeSync(full);
				}
			},
		);
	}

	// `node:tty` loads `node:net`; a pipe or a file is no terminal, which one fstat shows.
	// `/dev/null` is a character device, told apart by its device number on Linux only.
	it.runIf(fdWriter && runtimes.includes("node"))(
		"answers isTTY and columns for a pipe, a file, and on Linux /dev/null, without loading node:tty (node)",
		() => {
			const source = `${importCore("dist/index.js")}await new Crust("probe")
	.action(({ stdin, stdout, stderr }) => {
		const answer = \`\${stdin.isTTY} \${stdout.isTTY} \${stdout.columns} \${stderr.isTTY} \${stderr.columns}\`;
		const tty = process.moduleLoadList.includes("NativeModule tty");
		process.getBuiltinModule("node:fs").writeSync(3, \`\${answer} \${tty}\`);
	})
	.execute({ argv: [] });
`;
			const dir = mkdtempSync(join(tmpdir(), "crust-default-io-"));
			const file = openSync(join(dir, "io"), "w+");
			const devNull = openSync("/dev/null", "r+");
			try {
				for (const io of process.platform === "linux"
					? (["pipe", file, devNull] as const)
					: (["pipe", file] as const)) {
					const { output, status } = spawnSync("node", ["--input-type=module", "--eval", source], {
						stdio: [io, io, io, "pipe"],
						encoding: "utf8",
						timeout: 5000,
					});
					expect({ answer: output[3], status }, String(io)).toEqual({
						answer: "false false undefined false undefined false",
						status: 0,
					});
				}
			} finally {
				closeSync(file);
				closeSync(devNull);
				rmSync(dir, { recursive: true, force: true });
			}
		},
	);

	// A sandbox can refuse fstat on an inherited descriptor: the check must not then answer for isatty.
	it.runIf(fdWriter && runtimes.includes("node"))(
		"leaves isTTY to isatty when fstat fails (node)",
		() => {
			const source = `${importCore("dist/index.js")}const fs = process.getBuiltinModule("node:fs");
fs.fstatSync = () => {
	throw new Error("EPERM");
};
process.getBuiltinModule("node:tty").isatty = () => true;
await new Crust("probe")
	.action(({ stdout }) => {
		fs.writeSync(2, String(stdout.isTTY));
	})
	.execute({ argv: [] });
`;
			const { stderr, status } = spawnSync("node", ["--input-type=module", "--eval", source], {
				stdio: ["ignore", "pipe", "pipe"],
				encoding: "utf8",
				timeout: 5000,
			});
			expect({ stderr, status }).toEqual({ stderr: "true", status: 0 });
		},
	);
});
