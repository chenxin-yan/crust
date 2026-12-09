import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

const dist = (entry: string) => JSON.stringify(resolve(import.meta.dirname, "../dist", entry));

// The shipped artifact: a caller that keeps a whole file declares no fields, so its CLI must not
// carry the field engine (the transform check), the typed store's mutations (`readPersisted`), nor
// a lock it did not import.
// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles lockedFile without the typed store or the strict lock", () => {
	bundleBudget({
		name: "lockedFile",
		source: `import { lockedFile } from ${dist("file.js")};\nconsole.log(lockedFile({ dirPath: "/x", name: "c" }));\n`,
		target: "bun",
		absent: ["read-unstable transform", "readPersisted", "Refusing unsafe store directory"],
	});
});

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles strictFile without the typed store", () => {
	bundleBudget({
		name: "strictFile",
		source: `import { strictFile } from ${dist("file.js")};\nconsole.log(strictFile({ dirPath: "/x", name: "c" }));\n`,
		target: "bun",
		absent: ["read-unstable transform", "readPersisted"],
	});
});

// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
it("bundles a store with fileLock without the whole-file code", () => {
	bundleBudget({
		name: "createStore with fileLock",
		source: `import { createStore, fileLock } from ${dist("index.js")};\nconsole.log(createStore({ dirPath: "/x", name: "c", fields: {}, lock: fileLock() }));\n`,
		target: "bun",
		absent: ["next document"],
	});
});
