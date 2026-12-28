import { configDefaults, defineConfig } from "vite-plus";

import { runtimeInput, testEnv, testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";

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
				command: "crust build",
				dependsOn: [upstreamBuild],
				cache: {
					untrackedEnv: ["CRUST_TELEMETRY", "DO_NOT_TRACK"],
					input: [...runtimeInput, "!.crust/**"],
					output: [".crust/**"],
				},
			},
			// The tests run the staged create-crust; installed-tools.smoke.test.ts installs the staged crust.
			"test:task": {
				...toolingTasks["test:task"],
				dependsOn: ["stage:task", { task: "stage:task", from: ["dependencies"] }],
			},
		},
	},
});
