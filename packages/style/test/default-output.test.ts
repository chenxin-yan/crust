/**
 * @module-tag windows
 * @module-tag macos
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import { describe, expect, it, vi } from "vite-plus/test";

const program = join(import.meta.dirname, "fixtures/default-output.ts");
const runInTerminal = join(import.meta.dirname, "../../progress/test/fixtures/run-in-terminal.ts");

function run(command: string, ...args: ReadonlyArray<string>): string {
	vi.stubEnv("NO_COLOR", undefined);
	vi.stubEnv("FORCE_COLOR", undefined);
	vi.stubEnv("TERM", "xterm");
	try {
		const { stdout, stderr, status } = spawnSync(command, args, {
			encoding: "utf8",
			timeout: 30_000,
		});
		expect(stderr).toBe("");
		expect(status).toBe(0);
		return stdout;
	} finally {
		vi.unstubAllEnvs();
	}
}

// Bun takes about 5 ms to create `process.stdout`, so a style must not ask it for `isTTY`.
describe.each(["node", "bun"])("a style without an output on %s", (runtime) => {
	it("is plain on a pipe and does not read process.stdout", () => {
		expect(parseJsonText(run(runtime, program))).toEqual({ text: "x", readStdout: false });
	});

	it.skipIf(process.platform === "win32")("is styled on a terminal", () => {
		const recording = parseJsonText(run("bun", runInTerminal, "80", runtime, program));
		if (!isJsonObject(recording) || typeof recording.output !== "string") {
			throw new Error("The PTY fixture printed no recording");
		}
		expect(recording.exitCode).toBe(0);
		expect(parseJsonText(recording.output)).toEqual({
			text: "\u001b[1mx\u001b[22m",
			readStdout: false,
		});
	});
});
