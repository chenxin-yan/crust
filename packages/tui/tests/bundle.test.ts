import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: `json()` users import NonInteractiveError only to match it, which must not
// pull in OpenTUI (about 180 KB gzip; its package does not declare itself free of side effects).
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles NonInteractiveError without @opentui/core", () => {
	bundleBudget({
		name: "NonInteractiveError",
		source: `import { NonInteractiveError } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(NonInteractiveError);\n`,
		target: "node",
		external: ["@opentui/core"],
		absent: ["@opentui/core"],
	});
});
