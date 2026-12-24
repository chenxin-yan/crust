import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/test/support/perf-budget.ts";

it("bundles a spinner without dynamic colors, depth detection or hyperlinks", () => {
	bundleBudget({
		name: "spinner",
		source: `import { spinner } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(spinner);\n`,
		target: "node",
		absent: ["Invalid color input", "rebeccapurple", "256color", "8;;", "hyperlink URL"],
	});
});
