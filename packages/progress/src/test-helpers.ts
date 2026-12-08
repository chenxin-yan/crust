import { vi } from "vite-plus/test";

import type { TerminalOutput } from "./spinner.ts";

export interface FakeSink {
	sink: TerminalOutput;
	writes: Array<string>;
}

export function createFakeSink(isTTY = true, columns?: number): FakeSink {
	const writes: Array<string> = [];
	return { sink: { isTTY, columns, write: (text) => writes.push(text) }, writes };
}

/** Make `isatty` decide which descriptors are terminals: a failed `fstat` leaves the answer to it. */
export function stubTerminalFds(isTerminal: (fd: number) => boolean): void {
	vi.spyOn(process.getBuiltinModule("node:fs"), "fstatSync").mockImplementation(() => {
		throw new Error("EPERM");
	});
	vi.spyOn(process.getBuiltinModule("node:tty"), "isatty").mockImplementation(isTerminal);
}
