import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/test/support/perf-budget.ts";

const core = resolve(import.meta.dirname, "../../dist/index.js");
const extensions = resolve(import.meta.dirname, "../../dist/extensions/index.js");
const promptsEntry = resolve(import.meta.dirname, "../../dist/extensions/prompts.js");

it("keeps the optional help command out of a --help-only CLI", () => {
	bundleBudget({
		name: "help()",
		source: `import { defineCommand, execute } from ${JSON.stringify(core)};
import { help } from ${JSON.stringify(extensions)};
await execute(defineCommand("acme").extend(help()));`,
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		present: ["Usage:", '"Show help"', "onUnknownCommand"],
		absent: ["Show help for a command", "crust:help-command"],
	});
});

it("keeps the --help flag and error handler out of a help-command-only CLI", () => {
	bundleBudget({
		name: "helpCommand()",
		source: `import { defineCommand, execute } from ${JSON.stringify(core)};
import { helpCommand } from ${JSON.stringify(extensions)};
await execute(defineCommand("acme", {
	sections: [{ title: "Example", body: "acme help", only: ["crust:help"] }],
}).extend(helpCommand()));`,
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		present: ["Usage:", "Show help for a command", "crust:help-command"],
		absent: ['"Show help"', "onUnknownCommand"],
	});
});

// The shipped artifact: `prompts()` imports the prompts it asks with from the `@crustjs/prompts`
// root, which must leave out the ones it never asks with, such as `editor()`.
it("bundles a CLI with prompts() without editor()", () => {
	bundleBudget({
		name: "prompts()",
		source: `import { defineCommand, execute } from ${JSON.stringify(core)};
import { prompts } from ${JSON.stringify(promptsEntry)};
await execute(defineCommand("acme")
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
