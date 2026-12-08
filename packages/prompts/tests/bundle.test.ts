import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: the default theme decides color for the prompt's output stream, which must not
// pull in @crustjs/style's chain engine (shared prototype getters, CSS colour names).
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a prompt without @crustjs/style's chain engine", () => {
	bundleBudget({
		name: "input",
		source: `import { input } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(input);\n`,
		target: "node",
		absent: ["crust.style.steps", "rebeccapurple"],
	});
});
