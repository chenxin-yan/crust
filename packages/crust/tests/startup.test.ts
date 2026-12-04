import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { afterAll, expect, it } from "vite-plus/test";

const outDir = mkdtempSync(join(tmpdir(), "crust-startup-"));
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

/** The modules outside the bundle that `file` and the chunks it statically imports load. */
function staticExternalImports(file: string, seen = new Set<string>()): Array<string> {
	if (seen.has(file)) {
		return [];
	}
	seen.add(file);
	const source = readFileSync(join(outDir, file), "utf8");
	return [...source.matchAll(/^import\s*(?:[^"]*?\bfrom\s*)?"([^"]+)"/gmu)].flatMap(
		([, target = ""]) =>
			target.startsWith("./") ? staticExternalImports(target.slice(2), seen) : [target],
	);
}

// `crust --help` and `crust --version` must not load the build and publish code, nor the Node
// built-ins it imports: the commands import it on use, which a split bundle keeps out of start-up.
it.skipIf(!which("bun"))("the split crust CLI loads no build or publish code at start-up", () => {
	const result = spawnSync(
		"bun",
		[
			"build",
			resolve(import.meta.dirname, "../src/cli.ts"),
			"--target=bun",
			"--splitting",
			"--outdir",
			outDir,
		],
		{ encoding: "utf8", timeout: 30_000 },
	);
	expect(result.status, result.stderr).toBe(0);
	expect(staticExternalImports("cli.js")).toEqual([]);
});
