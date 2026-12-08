import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { importBudget } from "../../crust/tests/perf-budget.ts";

// A bundler hoists a module's static imports to the top of the bundle, even when the module
// itself is loaded with import(): a CLI command that never opens a store must not load the
// store's Node built-ins. The store gets them with process.getBuiltinModule when it runs.
// oxlint-disable-next-line vitest/expect-expect -- `importBudget` asserts.
it("the built store imports no Node built-in when it loads", () => {
	importBudget({
		name: "@crustjs/store",
		entry: resolve(import.meta.dirname, "../dist/index.js"),
		deny: ["node:"],
	});
});
