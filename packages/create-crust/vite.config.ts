import { configDefaults, defineConfig } from "vite-plus";

import { libraryTasks, testEnv, testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";

// `crust build` stages this CLI; there is no library to pack, so no `build:task`.
export default defineConfig({
	// templates/base/src/app.test.ts (and its staged copy) is the scaffolded project's test.
	test: {
		tags: testTags,
		env: testEnv,
		exclude: [...configDefaults.exclude, "templates/**", ".crust/**"],
	},
	run: {
		tasks: {
			...toolingTasks,
			"stage:task": {
				...libraryTasks["build:task"],
				command: "crust build",
				cache: { ...libraryTasks["build:task"].cache, output: [".crust/**"] },
			},
			// The tests run the staged create-crust; installed-tools.smoke.test.ts installs the staged crust.
			"test:task": {
				...toolingTasks["test:task"],
				dependsOn: ["stage:task", upstreamBuild, { task: "stage:task", from: ["devDependencies"] }],
			},
		},
	},
});
