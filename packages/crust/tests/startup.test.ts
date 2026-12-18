import { resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { it } from "vite-plus/test";

import { importBudget } from "./perf-budget.ts";

const src = resolve(import.meta.dirname, "../src");
const onUse = ["build.ts", "combine.ts", "publish.ts", "distribute.ts"].map((file) =>
	resolve(src, file),
);

// `crust --help` and `crust --version` must not run the build and publish code: the commands import
// it on use, which the one-file bundle keeps as a lazy initializer, run only when the command runs.
// oxlint-disable-next-line vitest/expect-expect -- `importBudget` asserts.
it.skipIf(!which("bun"))("the crust CLI reaches its build and publish code only on use", () => {
	importBudget({ name: "crust CLI", entry: resolve(src, "cli.ts"), deny: onUse, onUse });
});
