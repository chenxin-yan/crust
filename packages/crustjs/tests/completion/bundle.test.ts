import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/tests/perf-budget.ts";

// The shipped artifact: a CLI that imports `name` from the built package.
const importing = (name: string) =>
	`import { ${name} } from ${JSON.stringify(resolve(import.meta.dirname, "../../dist/completion/index.js"))};\nconsole.log(${name});\n`;

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles one shell's renderer without the other shells' templates", () => {
	bundleBudget({
		name: "renderBashCompletion",
		source: importing("renderBashCompletion"),
		target: "node",
		present: ["_init_completion"],
		absent: ["compdef", "complete -c", "Register-ArgumentCompleter"],
	});
});

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("leaves the build hook out of a Crust-built bundle", () => {
	bundleBudget({
		name: "completion",
		source: importing("completion"),
		target: "node",
		present: [".build("],
	});
	bundleBudget({
		name: "completion, Crust-built",
		source: importing("completion"),
		target: "node",
		define: { __CRUST_BUILT__: "true", __CRUST_ENTRY__: "undefined" },
		absent: [".build(", "completions/", "import.meta.dirname"],
	});
});
