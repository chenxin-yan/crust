import { resolve } from "node:path";

import { describe, it } from "vite-plus/test";

import { importBudget } from "../../crust/test/support/perf-budget.ts";

// Static node:* imports evaluate lazy getters even in a bundle.

const entry = resolve(import.meta.dirname, "../dist/index.js");

describe("crustjs startup imports", () => {
	it("limits startup imports to @crustjs/utils and excludes node:util", () => {
		importBudget({
			name: "crustjs",
			entry,
			allow: ["@crustjs/utils/"],
			// Loading `node:util` costs milliseconds on Bun; argv tokenizing is Crust's own.
			absent: ['"node:util"'],
		});
	});
});
