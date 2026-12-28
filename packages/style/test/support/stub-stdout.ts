import { vi } from "vite-plus/test";

/**
 * Make descriptor 1 a terminal or not for the next `import()` of the package, since a loaded copy
 * asks only once. A failed `fstat` leaves the answer to `isatty`.
 */
export function stubStdout(isTerminal: boolean): void {
	vi.resetModules();
	vi.spyOn(process.getBuiltinModule("node:fs"), "fstatSync").mockImplementation(() => {
		throw new Error("EPERM");
	});
	vi.spyOn(process.getBuiltinModule("node:tty"), "isatty").mockImplementation(
		(fd) => fd === 1 && isTerminal,
	);
}
