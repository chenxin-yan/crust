// Prints text styled without an `output`, and whether that read `process.stdout`.
import { writeSync } from "node:fs";

import { bold } from "../../src/index.ts";

let readStdout = false;
Object.defineProperty(process, "stdout", {
	get() {
		readStdout = true;
		return undefined;
	},
});
const text = bold("x");
writeSync(1, JSON.stringify({ text, readStdout }));
