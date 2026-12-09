import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

// The shipped artifact: a caller that keeps a whole file with `lockedFile` declares no fields, so
// its CLI must not carry the field engine (the transform check), nor a lock it did not import.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles lockedFile with fileLock without the field engine or the strict lock", () => {
	bundleBudget({
		name: "lockedFile with fileLock",
		source: `import { fileLock, lockedFile } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(lockedFile({ dirPath: "/x", name: "c", lock: fileLock() }));\n`,
		target: "bun",
		absent: ["read-unstable transform", "Refusing unsafe store directory"],
	});
});

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a store with fileLock without lockedFile", () => {
	bundleBudget({
		name: "createStore with fileLock",
		source: `import { createStore, fileLock } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(createStore({ dirPath: "/x", name: "c", fields: {}, lock: fileLock() }));\n`,
		target: "bun",
		absent: ["next document"],
	});
});
