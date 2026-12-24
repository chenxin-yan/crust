import { defineCommand } from "../../src/index.ts";
import { executeCrust } from "../support/helpers.ts";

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
	for (const argv of ARGVS) {
		const app = defineCommand("cli")
			.flags({
				verbose: { type: "boolean", short: "v" },
				count: { type: "number", short: "c" },
				quiet: { type: "boolean" },
			})
			.action(() => {});
		errors.push((await executeCrust(app, argv)).stderr);
	}
	return errors;
}
