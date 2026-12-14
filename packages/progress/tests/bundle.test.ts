import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a spinner without dynamic colors, depth detection or hyperlinks", () => {
	bundleBudget({
		name: "spinner",
		source: `import { spinner } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(spinner);\n`,
		target: "node",
		absent: ["Invalid color input", "rebeccapurple", "256color", "8;;", "hyperlink URL"],
	});
});
