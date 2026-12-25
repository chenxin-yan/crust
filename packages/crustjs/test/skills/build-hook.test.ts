import { fileURLToPath } from "node:url";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/test/support/perf-budget.ts";

// Bundle the published entry points so module-level code retained in dist counts too.
const source = (extension: string) =>
	`import { defineCommand, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { skills, skillFiles } from ${JSON.stringify(fileURLToPath(new URL("../../dist/skills/index.js", import.meta.url)))};
await execute(defineCommand("demo").extend(${extension}).action(() => {}));
`;

const RENDERER = "| Command | Type | Description | Documentation |";
const LINK_REPAIR = "Skipping skill link repair";

it("leaves the skill renderer out of a Crust-built bundle", () => {
	bundleBudget({
		name: "skills",
		source: source("skills()"),
		target: "bun",
		define: { __CRUST_BUILT__: "true" },
		present: [LINK_REPAIR],
		absent: [RENDERER],
	});
});

it("leaves the renderer, the command and link repair out of a Crust-built skillFiles() bundle", () => {
	bundleBudget({
		name: "skillFiles",
		source: source("skillFiles()"),
		target: "bun",
		define: { __CRUST_BUILT__: "true" },
		absent: [RENDERER, LINK_REPAIR, "Select agents to link", "Packaged skill name", "claude-code"],
	});
});
