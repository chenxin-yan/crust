import { defineConfig } from "vite-plus";

import { libraryTasks, pack, testTags } from "../../vite.shared.ts";

export default defineConfig({
	test: { tags: testTags },
	pack,
	run: {
		tasks: {
			...libraryTasks,
			typecheck: {
				...libraryTasks.typecheck,
				command: "tsc --noEmit && tsc --noEmit -p tests/fixtures/tsconfig.json",
			},
		},
	},
});
