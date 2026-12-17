import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { expect, it } from "vite-plus/test";

// Check the descriptors before creating process streams or loading node:tty (which loads node:net).
it.skipIf(process.platform === "win32")(
	"rejects a default through pipes without materializing the process streams or loading node:tty (node)",
	() => {
		const { stdout, stderr, status } = spawnSync(
			"node",
			[
				"--input-type=module",
				"--eval",
				`import { writeSync } from "node:fs";
const touched = [];
for (const name of ["stdin", "stdout", "stderr"]) {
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
const { canPrompt, confirm } = await import(${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))});
const answer = [canPrompt(), await confirm({ default: true }).catch(error => error.code)];
const tty = process.moduleLoadList.includes("NativeModule tty");
writeSync(1, JSON.stringify({ answer, touched, tty }));
`,
			],
			{ input: "", encoding: "utf8", timeout: 5000 },
		);
		expect(stderr).toBe("");
		expect(JSON.parse(stdout)).toEqual({
			answer: [false, "NON_INTERACTIVE"],
			touched: [],
			tty: false,
		});
		expect(status).toBe(0);
	},
);
