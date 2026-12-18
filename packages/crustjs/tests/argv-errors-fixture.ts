import { execute, Crust } from "../src/index.ts";
import { lineSink } from "./helpers.ts";

// Shared by argv-runtime-parity.test.ts in-process (Node) and as a Bun subprocess.
const ARGVS: Array<Array<string>> = [
	["x", "-z=x"],
	["x", "-zx"],
	["x", "-vz"],
	["--count", "-1"],
	["--verbose=1"],
	["--no-quiet"],
];

/** Runs every argv through one app and returns the stderr each invocation wrote. */
export async function argvErrors(): Promise<Array<string>> {
	const errors: Array<string> = [];
	// Each failed execute sets process.exitCode; the caller's process must keep its own.
	const originalExitCode = process.exitCode;
	try {
		for (const argv of ARGVS) {
			const lines: Array<string> = [];
			await execute(
				new Crust("cli")
					.flags({
						verbose: { type: "boolean", short: "v" },
						count: { type: "number", short: "c" },
						quiet: { type: "boolean" },
					})
					.action(() => {}),
				{ argv, io: { stdout: { write() {} }, stderr: lineSink(lines) } },
			);
			errors.push(lines.join("\n"));
		}
	} finally {
		// Bun ignores assigning `undefined`, so restore an unset code as 0, like executeCrust().
		process.exitCode = originalExitCode ?? 0;
	}
	return errors;
}
