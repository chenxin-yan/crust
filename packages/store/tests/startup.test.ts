import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { importBudget } from "../../crust/tests/perf-budget.ts";

// A bundler hoists a module's static imports to the top of the bundle, even when the module
// itself is loaded with import(): a CLI command that never opens a store must not load the
// store's Node built-ins. The store gets them with process.getBuiltinModule when it runs.
// oxlint-disable-next-line vitest/expect-expect -- `importBudget` asserts.
it.each(["index.js", "file.js"])(
	"the built store's %s imports no Node built-in when it loads",
	(entry) => {
		importBudget({
			name: `@crustjs/store ${entry}`,
			entry: resolve(import.meta.dirname, "../dist", entry),
			deny: ["node:"],
		});
	},
);
