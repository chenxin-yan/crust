import { defineConfig } from "vite-plus";

import { libraryTasks, pack, testTags } from "../../vite.shared.ts";

export default defineConfig({
	test: { tags: testTags },
	pack,
	run: {
		tasks: {
			...libraryTasks,
			// The pipe test runs a spinner inside a built Core action. Core itself depends on Progress.
			"test:task": {
				...libraryTasks["test:task"],
				dependsOn: ["dist", "crustjs#dist"],
			},
			typecheck: {
				...libraryTasks.typecheck,
				command: "tsc --noEmit && tsc --noEmit -p tests/fixtures/tsconfig.json",
			},
		},
	},
});
