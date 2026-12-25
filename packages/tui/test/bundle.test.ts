import { fileURLToPath } from "node:url";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/test/support/perf-budget.ts";

// A JSON command that only matches NonInteractiveError must not pull in either renderer.
it.each(["opentui", "vercel"])("bundles %s errors without either peer", (adapter) => {
	const entry = fileURLToPath(import.meta.resolve(`@crustjs/tui/${adapter}`));
	bundleBudget({
		name: `${adapter} NonInteractiveError`,
		source: `import { NonInteractiveError } from ${JSON.stringify(entry)};\nconsole.log(NonInteractiveError);\n`,
		target: "node",
		external: ["@opentui/core", "tui"],
		absent: ["@opentui/core", '"tui"'],
	});
});
