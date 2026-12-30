import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { which } from "../src/process.ts";
import {
	getAmbientTerminalIO,
	getTerminalIO,
	getTerminalSignal,
	isCI,
	registerLiveFrame,
	withAmbientTerminalIO,
	withProcessTerminalSignal,
	withTerminalIO,
	writeProcessOutput,
} from "../src/terminal.ts";

describe("isCI", () => {
	afterEach(() => vi.unstubAllEnvs());

	it.each([undefined, "", "0", "false", "FALSE"])("is false when CI=%j", (ci) => {
		vi.stubEnv("CI", ci);
		expect(isCI()).toBe(false);
	});

	it.each(["true", "1", "github-actions"])("is true when CI=%j", (ci) => {
		vi.stubEnv("CI", ci);
		expect(isCI()).toBe(true);
	});

	it("reads an explicit env instead of process.env", () => {
		vi.stubEnv("CI", "true");
		expect(isCI({})).toBe(false);
		vi.stubEnv("CI", undefined);
		expect(isCI({ CI: "1" })).toBe(true);
	});
});

/** The module loaded once more, as a bundle that inlines it a second time holds it. */
async function importCopy(copy: string): Promise<typeof import("../src/terminal.ts")> {
	const url = new URL(`../src/terminal.ts?copy=${copy}`, import.meta.url);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the query string is what loads a second copy, and TypeScript types an import by a computed specifier as `any`
	return (await import(url.href)) as typeof import("../src/terminal.ts");
}

describe("ambient terminal IO", () => {
	it("is absent outside a scope and available across async boundaries", async () => {
		const io = {
			stdout: (_text: string) => {},
			stderr: (_text: string) => {},
		};

		expect(getAmbientTerminalIO()).toBeUndefined();
		await withAmbientTerminalIO(io, async () => {
			await Promise.resolve();
			expect(getAmbientTerminalIO()).toBe(io);
		});
		expect(getAmbientTerminalIO()).toBeUndefined();
	});

	it("shares ambient callback lookup across bundled module copies", async () => {
		const first = await importCopy("first");
		const second = await importCopy("second");
		const io = { stdout: (_text: string) => {}, stderr: (_text: string) => {} };

		first.withAmbientTerminalIO(io, () => {
			expect(second.getAmbientTerminalIO()).toBe(io);
		});
	});

	it("line-buffers callback output through the shared stream scope", () => {
		const errors: Array<string> = [];
		withAmbientTerminalIO({ stdout: () => {}, stderr: (text) => errors.push(text) }, () => {
			const output = getTerminalIO()?.output;
			output?.write("first");
			output?.write(" line\nsecond\npartial");
		});
		expect(errors).toEqual(["first line", "second"]);
	});

	it("makes the bridge stream when its output is first read, and keeps it", () => {
		const getBuiltinModule = vi.spyOn(process, "getBuiltinModule");
		try {
			const io = { stdout: () => {}, stderr: () => {} };
			withAmbientTerminalIO(io, () => {
				withTerminalIO({ interactive: false }, () => {
					expect(getAmbientTerminalIO()).toBe(io);
				});
				expect(getBuiltinModule).not.toHaveBeenCalledWith("node:stream");
				const output = getTerminalIO()?.output;
				expect(getBuiltinModule).toHaveBeenCalledWith("node:stream");
				expect(getTerminalIO()?.output).toBe(output);
				expect(getAmbientTerminalIO()).toBe(io);
			});
		} finally {
			getBuiltinModule.mockRestore();
		}
	});

	it("replaces an enclosing bridge, read or not, and keeps explicit output", () => {
		const outer = { stdout: () => {}, stderr: () => {} };
		const inner = { stdout: () => {}, stderr: () => {} };
		withAmbientTerminalIO(outer, () => {
			withAmbientTerminalIO(inner, () => {
				expect(getAmbientTerminalIO()).toBe(inner);
			});
			const bridge = getTerminalIO()?.output;
			withTerminalIO({ input: process.stdin }, () => {
				withAmbientTerminalIO(inner, () => {
					expect(getAmbientTerminalIO()).toBe(inner);
					expect(getTerminalIO()?.output).not.toBe(bridge);
				});
			});
		});
		const explicit = { write: (_text: string) => {} };
		withTerminalIO({ output: explicit }, () => {
			withAmbientTerminalIO(inner, () => {
				expect(getTerminalIO()?.output).toBe(explicit);
				expect(getAmbientTerminalIO()).toBeUndefined();
			});
		});
	});

	it("merges nested input and output scopes", () => {
		const input = process.stdin;
		const output = { write: (_text: string) => {} };
		withTerminalIO({ input }, () => {
			withTerminalIO({ output }, () => {
				expect(getTerminalIO()).toEqual({ input, output });
			});
		});
	});
});

describe("terminal signal", () => {
	it("resolves the scope's signal before the process-wide one", async () => {
		const processSignal = new AbortController().signal;
		const scoped = new AbortController().signal;

		await withProcessTerminalSignal(processSignal, async () => {
			await Promise.resolve();
			expect(getTerminalSignal()).toBe(processSignal);
			withTerminalIO({ signal: scoped }, () => {
				withTerminalIO({ output: { write: () => {} } }, () => {
					expect(getTerminalSignal()).toBe(scoped);
				});
			});
		});
		expect(getTerminalSignal()).toBeUndefined();
	});
});

// `node:tty` loads `node:net`, and `node:async_hooks` costs Bun start-up: a piped stderr and an
// absent terminal scope need neither.
describe("process terminal IO", () => {
	const source = `const loaded = [];
const getBuiltinModule = process.getBuiltinModule;
process.getBuiltinModule = (id) => {
	loaded.push(id);
	return getBuiltinModule(id);
};
const { getAmbientTerminalIO, getTerminalIO, processStderr } = await import(${JSON.stringify(resolve(import.meta.dirname, "../dist/terminal.js"))});
const onImport = loaded.splice(0);
processStderr.write("first");
processStderr.write("second");
const onWrite = loaded.splice(0);
const answer = [processStderr.isTTY, getTerminalIO(), getAmbientTerminalIO()];
getBuiltinModule("node:fs").writeSync(1, JSON.stringify({ onImport, onWrite, onRead: loaded, answer }));
`;

	for (const runtime of ["node", ...(which("bun") ? ["bun"] : [])]) {
		it.skipIf(process.platform === "win32")(
			`looks up fs once for piped writes and skips tty and async_hooks without a scope (${runtime})`,
			() => {
				const { stdout, stderr, status } = spawnSync(
					runtime,
					["--input-type=module", "--eval", source],
					{
						stdio: ["ignore", "pipe", "pipe"],
						encoding: "utf8",
						timeout: 5000,
					},
				);
				expect({ ...JSON.parse(stdout), stderr, status }).toEqual({
					onImport: [],
					onWrite: ["node:fs"],
					onRead: ["node:fs"],
					stderr: "firstsecond",
					answer: [false, null, null],
					status: 0,
				});
			},
		);
	}
});

/**
 * Hand `write` the bytes of each `fs.writeSync` call, which is how the shared process writer
 * reaches a descriptor. With `only`, a call to any other descriptor goes to the real `writeSync`.
 */
function stubWriteSync(write: (fd: number, bytes: Buffer) => void, only?: number): void {
	const fs = process.getBuiltinModule("node:fs");
	const writeSync = fs.writeSync;
	// Vitest types the mock by the string overload of `writeSync`; the shared writer passes bytes.
	vi.spyOn(fs, "writeSync").mockImplementation((fd, data: string | Uint8Array, offset) => {
		if (only !== undefined && fd !== only) {
			// One call per overload: the third argument is a file position for a string and an offset for bytes.
			return typeof data === "string" ? writeSync(fd, data, offset) : writeSync(fd, data, offset);
		}
		if (typeof data === "string") {
			throw new TypeError("Expected the bytes the shared process writer passes, not a string");
		}
		const bytes = Buffer.from(data.subarray(offset ?? 0));
		write(fd, bytes);
		return bytes.length;
	});
}

/** Capture fd writes, with `ttys` reporting as terminals. */
function captureWrites(ttys: ReadonlyArray<number>): Array<string> {
	const written: Array<string> = [];
	// A failed `fstat` leaves the answer to `isatty`.
	vi.spyOn(process.getBuiltinModule("node:fs"), "fstatSync").mockImplementation(() => {
		throw new Error("EPERM");
	});
	vi.spyOn(process.getBuiltinModule("node:tty"), "isatty").mockImplementation((fd) =>
		ttys.includes(fd),
	);
	stubWriteSync((fd, bytes) => written.push(`${fd}:${bytes.toString("utf8")}`));
	return written;
}

describe("writeProcessOutput", () => {
	afterEach(() => vi.restoreAllMocks());

	it.skipIf(process.platform === "win32")(
		"erases a live frame before a line to a terminal and redraws it after",
		() => {
			const written = captureWrites([1, 2]);
			const release = registerLiveFrame({
				clear: () => written.push("clear"),
				redraw: () => written.push("redraw"),
			});
			try {
				writeProcessOutput(1, "built\n");
				writeProcessOutput(2, "partial");
			} finally {
				release();
			}
			writeProcessOutput(2, "after\n");

			expect(written).toEqual(["clear", "1:built\n", "redraw", "clear", "2:partial", "2:after\n"]);
		},
	);

	it.skipIf(process.platform === "win32")("leaves the frame alone for a redirected fd", () => {
		const written = captureWrites([2]);
		const release = registerLiveFrame({
			clear: () => written.push("clear"),
			redraw: () => written.push("redraw"),
		});
		try {
			writeProcessOutput(1, "to a file\n");
		} finally {
			release();
		}

		expect(written).toEqual(["1:to a file\n"]);
	});

	// Windows writes through the process streams instead.
	it.skipIf(process.platform === "win32")(
		"drops only the failed write after a transient error such as ENOSPC",
		() => {
			const written: Array<string> = [];
			let failNext = true;
			stubWriteSync((_fd, bytes) => {
				if (failNext) {
					failNext = false;
					throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
				}
				written.push(bytes.toString("utf8"));
			}, 2);

			writeProcessOutput(2, "lost\n");
			writeProcessOutput(2, "kept\n");

			expect(written).toEqual(["kept\n"]);
		},
	);

	it.skipIf(process.platform === "win32")(
		"throws a failed stdout write: a closed reader as SIGPIPE cancellation, else the error",
		() => {
			const fs = process.getBuiltinModule("node:fs");
			let code = "EPIPE";
			const failure = () => Object.assign(new Error(code), { code });
			vi.spyOn(fs, "writeSync").mockImplementation(() => {
				throw failure();
			});

			let thrown: unknown;
			try {
				writeProcessOutput(1, "line\n");
			} catch (error) {
				thrown = error;
			}
			expect(thrown).toBeInstanceOf(DOMException);
			expect(thrown).toMatchObject({ name: "AbortError", cause: "SIGPIPE" });

			code = "ENOSPC";
			expect(() => writeProcessOutput(1, "line\n")).toThrow(
				expect.objectContaining({ code: "ENOSPC" }),
			);
			code = "EPIPE";
			expect(() => writeProcessOutput(2, "line\n")).not.toThrow();
		},
	);
});
