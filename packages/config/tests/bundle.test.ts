import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: config keeps its files whole with the store's `lockedFile`, and core
// converts each setting, so a CLI with a config and no store of its own must not carry the
// store's field engine (the transform check).
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles defineConfig without the store's field engine", () => {
	bundleBudget({
		name: "defineConfig",
		source: `import { defineConfig } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(defineConfig({ name: "acme", user: { region: { type: "string" } } }));\n`,
		target: "bun",
		absent: ["read-unstable transform"],
	});
});
