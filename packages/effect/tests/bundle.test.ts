import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: the tagged classes and HandlerInput are built by top-level calls, which a
// bundler keeps unless they are marked pure.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles one tagged error class without the others or HandlerInput", () => {
	bundleBudget({
		name: "CrustParseError",
		source: `import { CrustParseError } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(CrustParseError);\n`,
		target: "node",
		present: ["CrustParseError"],
		absent: [
			"CrustDefinitionError",
			"CrustValidationError",
			"CrustCommandNotFoundError",
			"CrustEnvError",
			"CrustOutputError",
			"@crustjs/effect/HandlerInput",
		],
	});
});
