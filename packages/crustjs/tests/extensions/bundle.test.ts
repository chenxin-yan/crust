import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/tests/perf-budget.ts";

const core = resolve(import.meta.dirname, "../../dist/index.js");
const extensions = resolve(import.meta.dirname, "../../dist/extensions/index.js");
const promptsEntry = resolve(import.meta.dirname, "../../dist/extensions/prompts.js");

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("keeps the optional help command out of a --help-only CLI", () => {
	bundleBudget({
		name: "help()",
		source: `import { Crust, execute } from ${JSON.stringify(core)};
import { help } from ${JSON.stringify(extensions)};
await execute(new Crust("acme").extend(help()));`,
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		present: ["Usage:"],
		absent: ["Show help for a command"],
	});
});

// The shipped artifact: `prompts()` imports the prompts it asks with from the `@crustjs/prompts`
// root, which must leave out the ones it never asks with, such as `editor()`.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a CLI with prompts() without editor()", () => {
	bundleBudget({
		name: "prompts()",
		source: `import { Crust, execute } from ${JSON.stringify(core)};
import { prompts } from ${JSON.stringify(promptsEntry)};
await execute(new Crust("acme")
	.extend(prompts())
	.flags({ name: { type: "string", prompt: "Name" } })
	.action(({ flags, stdout }) => stdout(flags.name ?? "")));
`,
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		present: ["crust:prompts"],
		absent: ["VISUAL"],
	});
});
