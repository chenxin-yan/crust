import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { describe, expect, it } from "vite-plus/test";

import { argvErrors } from "./fixtures/argv-errors.ts";
import { defined } from "./support/helpers.ts";

const fixture = resolve(import.meta.dirname, "fixtures/argv-errors.ts");
const bunPath = which("bun");

describe("argv errors across runtimes", () => {
	it("match between Bun and Node", async () => {
		const node = await argvErrors();
		expect(node).toEqual([
			expect.stringContaining('Unknown flag "-z"'),
			expect.stringContaining('Unknown flag "-z"'),
			expect.stringContaining('Unknown flag "-z"'),
			"",
			expect.stringContaining('Flag "--verbose" does not take a value'),
			expect.stringContaining('Flag "--quiet" does not support negation ("--no-quiet")'),
		]);

		const result = spawnSync(
			defined(bunPath, "bun on PATH"),
			[
				"--input-type=module",
				"--eval",
				`import { argvErrors } from ${JSON.stringify(fixture)};
console.log(JSON.stringify(await argvErrors()));`,
			],
			{ encoding: "utf8", timeout: 10_000 },
		);
		expect(result.stderr).toBe("");
		expect(result.status).toBe(0);
		expect(JSON.parse(result.stdout)).toEqual(node);
	});
});
