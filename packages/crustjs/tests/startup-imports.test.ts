import { resolve } from "node:path";

import { beforeAll, describe, it } from "vite-plus/test";

import { importBudget } from "../../crust/tests/perf-budget.ts";
import { ensureDist } from "./helpers.ts";

// Static node:* imports evaluate lazy getters even in a bundle.

const entry = resolve(import.meta.dirname, "../dist/index.js");

beforeAll(ensureDist);

describe("crustjs startup imports", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `importBudget` asserts.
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
