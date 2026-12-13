import { defineConfig } from "vite-plus";

import { libraryTasks, pack, testTags } from "../../vite.shared.ts";

export default defineConfig({
	test: { tags: testTags },
	pack,
	run: {
		tasks: {
			...libraryTasks,
			"check:types:task": {
				...libraryTasks["check:types:task"],
				command: "tsc --noEmit && tsc --noEmit -p tests/fixtures/tsconfig.json",
			},
		},
	},
});
