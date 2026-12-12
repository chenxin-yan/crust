import { resolve } from "node:path";

import { describe, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: one module, so only statement-level tree-shaking applies.
const styleEntry = resolve(import.meta.dirname, "../dist/index.js");

describe("bare colour exports", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundle without the chain engine or CSS colour names", () => {
		bundleBudget({
			name: "bold, cyan, dim",
			source: `import { bold, cyan, dim } from ${JSON.stringify(styleEntry)};\nconsole.log(bold("x"), cyan("x"), dim("x"));\n`,
			target: "bun",
			absent: [
				"crust.style.steps",
				"rebeccapurple",
				"brightMagenta",
				// Neither color depth detection nor `link()`'s closing sequence.
				"256color",
				"8;;",
			],
		});
	});
});

describe("link", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundles without chains, colour parsing or depth detection", () => {
		bundleBudget({
			name: "link",
			source: `import { link } from ${JSON.stringify(styleEntry)};\nconsole.log(link("docs", "https://crustjs.com"));\n`,
			target: "bun",
			absent: ["crust.style.steps", "rebeccapurple", "256color"],
		});
	});
});

describe("createPlainStyle", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundles without the chain engine or CSS colour names", () => {
		bundleBudget({
			name: "createPlainStyle",
			source: `import { createPlainStyle } from ${JSON.stringify(styleEntry)};\nconst s = createPlainStyle({ output: { isTTY: true } });\nconsole.log(s.bold(s.cyan("x")));\n`,
			target: "bun",
			absent: ["crust.style.steps", "rebeccapurple", "256color", "8;;"],
		});
	});
});
