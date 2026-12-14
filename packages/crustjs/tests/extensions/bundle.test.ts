import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/tests/perf-budget.ts";

const core = resolve(import.meta.dirname, "../../dist/index.js");
const promptsEntry = resolve(import.meta.dirname, "../../dist/extensions/prompts.js");

// The shipped artifact: `prompts()` imports the prompts it asks with from the `@crustjs/prompts`
// root, which must leave out the ones it never asks with, such as `editor()`.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a CLI with prompts() without editor()", () => {
	bundleBudget({
		name: "prompts()",
		source: `import { Crust } from ${JSON.stringify(core)};
import { prompts } from ${JSON.stringify(promptsEntry)};
await new Crust("acme")
	.extend(prompts())
	.flags({ name: { type: "string", prompt: "Name" } })
	.action(({ flags, stdout }) => stdout(flags.name ?? ""))
	.execute();
`,
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		absent: ["VISUAL"],
	});
});
