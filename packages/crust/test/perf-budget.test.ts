import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vite-plus/test";

import { hasBun, importBudget, startupBudget } from "./support/perf-budget.ts";

const dir = mkdtempSync(join(tmpdir(), "crust-perf-budget-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Bun's bundler metafile lists an import used only as a type, which the program never loads.
it("an import used only as a type does not count against an import budget", () => {
	writeFileSync(join(dir, "types.ts"), "export type Name = string;\n");
	writeFileSync(
		join(dir, "entry.ts"),
		`import type { Stats } from "node:fs";
import { type Dirent } from "node:fs/promises";
import { Name } from "./types.ts";
import { join } from "node:path";
export const describe = (stats: Stats, entry: Dirent, name: Name) => join(name, String(stats.size), entry.name);
`,
	);
	const { startup } = importBudget({
		name: "type-only imports",
		entry: join(dir, "entry.ts"),
		deny: ["node:fs", join(dir, "types.ts")],
	});
	expect(startup).toContain("node:path");
});

it("a module the entry imports statically is not loaded on use", () => {
	const eager = join(dir, "eager.ts");
	writeFileSync(eager, "export const eager = 1;\n");
	writeFileSync(join(dir, "static.ts"), 'import "./eager.ts";\n');
	expect(() =>
		importBudget({ name: "static import", entry: join(dir, "static.ts"), onUse: [eager] }),
	).toThrow("does not reach only through import()");
});

describe.skipIf(!hasBun)("startupBudget", () => {
	const entry = join(dir, "cli.ts");
	writeFileSync(entry, 'process.getBuiltinModule("async_hooks");\n');
	const cli = startupBudget({ name: "built-in names", entry });

	it("counts a built-in read without its node: prefix", () => {
		expect(() => cli.expectRun([], { doesNotLoad: ["node:async_hooks"] })).toThrow(
			"loads modules it must not",
		);
		cli.expectRun([], { loads: ["node:async_hooks"] });
	});
});
