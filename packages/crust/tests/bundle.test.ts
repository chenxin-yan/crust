import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "./perf-budget.ts";

// The shipped artifact: a scaffolder that reads the target names and the tsdown pins, and checks
// a package name, must not carry the build pipeline of the root entry.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles @crustjs/crust/metadata without the build pipeline", () => {
	bundleBudget({
		name: "@crustjs/crust/metadata",
		source: `import { BUN_TARGET_NAMES, isNewNpmPackageName, NODE_BINARY_BACKEND, NODE_TARGET_NAMES } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/metadata.js"))};\nconsole.log(BUN_TARGET_NAMES, isNewNpmPackageName("my-cli"), NODE_BINARY_BACKEND, NODE_TARGET_NAMES);\n`,
		target: "node",
		absent: ["Invalid package.json crust.runtime"],
	});
});
