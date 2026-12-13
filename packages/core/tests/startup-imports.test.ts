import { resolve } from "node:path";

import { beforeAll, describe, it } from "vite-plus/test";

import { importBudget } from "../../crust/tests/perf-budget.ts";
import { ensureDist } from "./helpers.ts";

// Static node:* imports evaluate lazy getters even in a bundle.

const entry = resolve(import.meta.dirname, "../dist/index.js");

beforeAll(ensureDist);

describe("@crustjs/core startup imports", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `importBudget` asserts.
	it("imports no Node built-in and no package other than @crustjs/utils", () => {
		importBudget({ name: "@crustjs/core", entry, allow: ["@crustjs/utils/"] });
	});

	// Loading `node:util` costs milliseconds on Bun; argv tokenizing is Crust's own.
	// oxlint-disable-next-line vitest/expect-expect -- `importBudget` asserts.
	it("never loads node:util", () => {
		importBudget({ name: "@crustjs/core", entry, absent: ['"node:util"'] });
	});
});
