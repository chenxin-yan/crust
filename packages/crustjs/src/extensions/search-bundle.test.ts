import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/tests/perf-budget.ts";

/** A minified bundle, as `crust build` makes it, of a CLI that extends `extensions`. */
function cli(extensions: string): string {
	return `import { Crust, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { ${extensions} } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs/extensions")))};
await execute(new Crust("demo").extend(${extensions}()).action(() => {}));
`;
}

// The word pattern of @crustjs/utils/search, which minification keeps as written.
const RANKING = String.raw`[\p{L}\p{N}]+`;
const RENDERER = "No command matches";

it("bundles the search ranking only into a CLI that extends search()", () => {
	const define = { __CRUST_BUILT__: "true", __CRUST_ENTRY__: JSON.stringify("demo") };
	bundleBudget({
		name: "help()",
		source: cli("help"),
		target: "bun",
		define,
		absent: [RANKING, RENDERER, "search/v1-"],
		present: ["Usage:"],
	});

	bundleBudget({
		name: "search() without a staged catalog",
		source: cli("search"),
		target: "node",
		define: { __CRUST_BUILT__: "true", __CRUST_ENTRY__: "undefined" },
		absent: ["search/v1-", "import.meta.dirname"],
		present: [RANKING, RENDERER],
	});

	const { path, text: withSearch } = bundleBudget({
		name: "search()",
		source: cli("search"),
		target: "bun",
		define,
		absent: ["Invalid search catalog name"],
		present: [RANKING, RENDERER, "search/v1-"],
	});
	// Registering an Extension from a second copy of Core fails only at runtime.
	expect(execFileSync("bun", [path], { encoding: "utf8", timeout: 10_000 })).toBe("");
	// Once each: bundled one time.
	expect(withSearch.split(RANKING)).toHaveLength(2);
	expect(withSearch.split(RENDERER)).toHaveLength(2);
}, 60_000);
