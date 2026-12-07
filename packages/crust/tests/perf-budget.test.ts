import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, expect, it } from "vite-plus/test";

import { importBudget } from "./perf-budget.ts";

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
