import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/test/support/perf-budget.ts";

// `crust build` runs build hooks from source; a CLI it bundles should not carry the page renderer.
it("leaves the page renderer out of a Crust-built bundle", () => {
	const source = `import { defineCommand, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { man } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs/man")))};
await execute(defineCommand("demo").extend(man()).action(({ stdout }) => stdout("ran")));
`;
	bundleBudget({ name: "man", source, target: "bun", present: [".Sh NAME"] });
	const { path } = bundleBudget({
		name: "man, Crust-built",
		source,
		target: "bun",
		define: { __CRUST_BUILT__: "true" },
		absent: [".Sh NAME"],
	});
	const result = spawnSync("bun", [path], { encoding: "utf8", timeout: 30_000 });
	expect(result.status, result.stderr || result.error?.message).toBe(0);
	expect(result.stdout).toBe("ran\n");
});
