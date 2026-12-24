import type { Terminal } from "@xterm/headless";
import { vi } from "vite-plus/test";

import type { TerminalOutput } from "../../src/spinner.ts";

interface FakeOutput {
	output: TerminalOutput;
	writes: Array<string>;
}

export function createFakeOutput(isTTY = true, columns?: number): FakeOutput {
	const writes: Array<string> = [];
	return { output: { isTTY, columns, write: (text) => writes.push(text) }, writes };
}

/** Make `isatty` decide which descriptors are terminals: a failed `fstat` leaves the answer to it. */
export function stubTerminalFds(isTerminal: (fd: number) => boolean): void {
	vi.spyOn(process.getBuiltinModule("node:fs"), "fstatSync").mockImplementation(() => {
		throw new Error("EPERM");
	});
	vi.spyOn(process.getBuiltinModule("node:tty"), "isatty").mockImplementation(isTerminal);
}

/**
 * Hand `write` the bytes of each `fs.writeSync` call, which is how the shared process writer
 * reaches a descriptor. With `only`, a call to any other descriptor goes to the real `writeSync`.
 */
export function stubWriteSync(write: (fd: number, bytes: Buffer) => void, only?: number): void {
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

/** Join soft-wrapped xterm rows before trimming the edges of the screen. */
export function logicalLines(terminal: Terminal): Array<string> {
	let text = "";
	for (let index = 0; index < terminal.buffer.active.length; index++) {
		const line = terminal.buffer.active.getLine(index);
		text += (line?.isWrapped ? "" : "\n") + (line?.translateToString(true) ?? "");
	}
	return text.trim().split("\n");
}
