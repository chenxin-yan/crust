import { defineConfig } from "vite-plus";

import {
	libraryTasks,
	pack,
	runtimeInput,
	testEnv,
	testTags,
	upstreamBuild,
} from "../../vite.shared.ts";

// The programmatic `build()` library. The `crust` executable itself is staged
// by `crust build` (`stage:task` below), which ships this `dist/` via
// `crust.include` and carries `exports` into the generated root package.
export default defineConfig({
	test: { tags: testTags, env: testEnv },
	pack: {
		...pack,
		entry: ["src/index.ts", "src/metadata.ts"],
		// The Node binary backend is the project's own (tsdown, found in the
		// project at build time, never imported); the CLI bundle inlines everything
		// else, so the library bundles the workspace packages' code, acorn,
		// validate-npm-package-name and verkit.
		// Declarations stay external, so the re-exported `BuildReport` is
		// `crustjs`'s own type rather than a bundled copy. package.json
		// declares crustjs as the peer that resolves those types.
		deps: {
			alwaysBundle: [
				/^crustjs(?:\/|$)/,
				/^@crustjs\//,
				/^acorn$/,
				/^validate-npm-package-name$/,
				/^verkit$/,
			],
			// An empty list, not omitted: tsdown falls back to the JS list otherwise.
			dts: { alwaysBundle: [] },
		},
		// This package.json is never published as-is; tests/library.integration.test.ts
		// runs publint and attw against the staged root package instead.
		publint: false,
		attw: false,
	},
	// Two cached stages: each restores only its own output, and staging
	// fingerprints `dist/`, so a library-only change re-stages `.crust/`.
	run: {
		tasks: {
			...libraryTasks,
			"stage:task": {
				command: "node src/cli.ts build",
				dependsOn: ["build:task", upstreamBuild],
				cache: {
					env: ["CI"],
					input: [...runtimeInput, "dist/**", "!.crust/**"],
					output: [".crust/**"],
				},
			},
			// The integration tests exercise the staged CLI and its library exports.
			"test:task": {
				...libraryTasks["test:task"],
				dependsOn: ["stage:task", upstreamBuild],
			},
		},
	},
});
