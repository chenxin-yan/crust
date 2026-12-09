import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: the default theme decides color for the spinner's output, which must not
// pull in @crustjs/style's chain engine (shared prototype getters, CSS colour names), nor the
// exported `defaultTheme` the spinner never uses, built from @crustjs/style's bare styles.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a spinner without @crustjs/style's chain engine or the unused default theme", () => {
	bundleBudget({
		name: "spinner",
		source: `import { spinner } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(spinner);\n`,
		target: "node",
		// The bare `magenta` is `color(35, 39)`; only `defaultTheme` uses it.
		absent: ["crust.style.steps", "rebeccapurple", "(35,39)"],
	});
});
