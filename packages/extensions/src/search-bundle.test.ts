import { fileURLToPath } from "node:url";

import { expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

/** A minified bundle, as `crust build` makes it, of a CLI that extends `extensions`. */
function cli(extensions: string): string {
	return `import { Crust } from ${JSON.stringify(fileURLToPath(import.meta.resolve("@crustjs/core")))};
import { ${extensions} } from ${JSON.stringify(fileURLToPath(new URL("./index.ts", import.meta.url)))};
await new Crust("demo").extend(${extensions}()).action(() => {}).execute();
`;
}

// The word pattern of @crustjs/utils/search, which minification keeps as written.
const RANKING = String.raw`[\p{L}\p{N}]+`;
const RENDERER = "No command matches";

it("bundles the search ranking and the help renderer only into a CLI that extends them", () => {
	const define = { __CRUST_BUILT__: "true" };
	bundleBudget({
		name: "help()",
		source: cli("help"),
		target: "bun",
		define,
		absent: [RANKING, RENDERER],
		present: ["Usage:"],
	});

	const withSearch = bundleBudget({
		name: "search()",
		source: cli("search"),
		target: "bun",
		define,
		present: [RANKING, RENDERER],
	}).text;
	// Once each: bundled one time.
	expect(withSearch.split(RANKING)).toHaveLength(2);
	expect(withSearch.split(RENDERER)).toHaveLength(2);

	bundleBudget({
		name: "didYouMean()",
		source: cli("didYouMean"),
		target: "bun",
		define,
		absent: ["Usage:"],
	});
}, 60_000);
