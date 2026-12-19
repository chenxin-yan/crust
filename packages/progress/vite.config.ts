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
				dependsOn: ["build:task", "crustjs#build:task"],
			},
			"check:types:task": {
				...libraryTasks["check:types:task"],
				command: "tsc --noEmit && tsc --noEmit -p tests/fixtures/tsconfig.json",
			},
		},
	},
});
