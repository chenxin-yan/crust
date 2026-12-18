import { defineConfig } from "vite-plus";

import { libraryTasks, pack, testTags } from "../../vite.shared.ts";

export default defineConfig({
	test: { tags: testTags },
	pack: {
		...pack,
		entry: [
			"src/index.ts",
			"src/tooling.ts",
			"src/completion/index.ts",
			"src/config/index.ts",
			"src/env/index.ts",
			"src/extensions/index.ts",
			"src/extensions/prompts.ts",
			"src/man/index.ts",
			"src/openapi/index.ts",
			"src/skills/index.ts",
			"src/testing/index.ts",
			"src/testing/interactive.ts",
		],
	},
	run: {
		tasks: {
			...libraryTasks,
			// Builder typing must also hold for a consumer who turns `strictFunctionTypes` off.
			"check:types:task": {
				...libraryTasks["check:types:task"],
				command: "tsc --noEmit && tsc --noEmit -p tsconfig.no-strict-function-types.json",
			},
		},
	},
});
