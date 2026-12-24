import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { describe, expect, it } from "vite-plus/test";

// The default output shares Core's stderr writer, so a spinner inside a Crust action writes in
// order with the action's own `stderr()` lines; neither it nor its color detection creates
// `process.stdout` or `process.stderr`, or loads `node:tty` (which loads `node:net`) for a pipe.
const dist = (pkg: string) =>
	JSON.stringify(resolve(import.meta.dirname, "../..", pkg, "dist/index.js"));

describe("default spinner output through a pipe", () => {
	it.skipIf(process.platform === "win32")(
		"writes through Core's stderr writer without materializing the process streams or loading node:tty (node)",
		() => {
			const { stdout, stderr, status } = spawnSync(
				"node",
				[
					"--input-type=module",
					"--eval",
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
const { defineCommand, execute } = await import(${dist("crustjs")});
const { spinner } = await import(${dist("progress")});
await execute(defineCommand("pipe-cli")
	.action(async ({ stderr }) => {
		stderr("before");
		await spinner({ message: "Working", sigint: false, task: () => {} });
		stderr("after");
	}), { argv: [] });
writeSync(1, JSON.stringify({ touched, tty: process.moduleLoadList.includes("NativeModule tty") }));
`,
				],
				{ encoding: "utf8", env: { ...process.env, NO_COLOR: "1" }, timeout: 5000 },
			);
			expect(stderr).toBe("before\n✓ Working\nafter\n");
			expect(JSON.parse(stdout)).toEqual({ touched: [], tty: false });
			expect(status).toBe(0);
		},
	);
});
