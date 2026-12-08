import { spawnSync } from "node:child_process";

import type { UserConfig } from "vite-plus";

// Settings every workspace package's vite.config.ts spreads. These tasks own
// the actual build, test and type-check commands; a package whose command
// differs overrides the task in its own vite.config.ts. Task names carry
// a `:task` suffix because a name cannot be both a package.json script and a
// vite.config.ts task; the `build`, `test` and `check:types` scripts are
// aliases that run `vp run <name>:task`, so they also get each task's
// dependencies and cache settings.

type RunTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

/** tsdown options shared by every published library; packages add `entry`. */
export const pack = {
	fixedExtension: false,
	// Keep shared-chunk export names readable: compiler errors print them (`import("…").Crust`, not `.H`).
	outputOptions: { minifyInternalExports: false },
	publint: "ci-only",
	attw: {
		enabled: "ci-only",
		profile: "esm-only",
		level: "error",
	},
} satisfies UserConfig["pack"];

/** Builds each workspace package this package depends on first. */
export const upstreamBuild = {
	task: "build:task",
	from: ["dependencies", "devDependencies"],
} satisfies { task: string; from: Array<"dependencies" | "devDependencies"> };

/** `mise.toml` pins the Node and Bun every task runs on; file tracking cannot see that. */
export const runtimeInput = [
	{ auto: true },
	{ pattern: "mise.toml", base: "workspace" },
] satisfies Array<{ auto: boolean } | { pattern: string; base: "workspace" }>;

/** Type check and test after the workspace packages they import are built. */
export const toolingTasks = {
	"check:types:task": {
		command: "tsc --noEmit",
		dependsOn: [upstreamBuild],
		cache: {
			input: runtimeInput,
			output: [],
		},
	},
	"test:task": {
		command: "vp test",
		dependsOn: [upstreamBuild],
		cache: false,
	},
} satisfies RunTasks;

/**
 * Library packages build `dist`; their tests also need their own build. A Crust-built CLI
 * (`packages/crust`, `packages/create-crust`) stages `.crust` in a `stage:task` of its own.
 */
export const libraryTasks = {
	...toolingTasks,
	"build:task": {
		command: "vp pack",
		dependsOn: [upstreamBuild],
		cache: {
			env: ["CI"],
			input: [...runtimeInput, "!dist/**", "!.crust/**"],
			output: ["dist/**"],
		},
	},
	"test:task": {
		...toolingTasks["test:task"],
		dependsOn: ["build:task", upstreamBuild],
	},
} satisfies RunTasks;

/**
 * Environment of the tests that build and run Crust CLIs. A Node package runs with a V8 code cache
 * in the user's cache directory; `NODE_DISABLE_COMPILE_CACHE` keeps those runs out of it. A test
 * that starts a CLI with an environment of its own passes this variable on.
 */
export const testEnv = { NODE_DISABLE_COMPILE_CACHE: "1" };

/**
 * Test tags, declared by every project so a tagged file runs from the root (`pnpm test`) and
 * from its package alike. A file opts in with a `@module-tag` comment, a suite with `tags`.
 */
export const testTags = [
	{ name: "windows", description: "Also runs in the Windows CI job" },
	{ name: "macos", description: "Also runs in the macOS CI job" },
	{ name: "network", description: "Installs packages from a registry" },
	{
		name: "mise",
		description:
			"Runs the oldest supported Node.js or Bun through mise; skipped without mise outside CI",
		skip: !process.env.CI && spawnSync("mise", ["--version"], { stdio: "ignore" }).status !== 0,
	},
];
