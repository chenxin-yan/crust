import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { afterAll, expect, it } from "vite-plus/test";

const packageDir = resolve(import.meta.dirname, "..");
const outDir = mkdtempSync(join(tmpdir(), "crust-startup-"));
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

type MetafileInputs = Record<string, { imports: Array<{ path: string; kind: string }> }>;

/** The modules `from` reaches through edges of `kinds`, as absolute paths. */
function reach(inputs: MetafileInputs, from: string, kinds: ReadonlyArray<string>): Set<string> {
	const reached = new Set([resolve(packageDir, from)]);
	const byPath = new Map(
		Object.entries(inputs).map(([key, input]) => [resolve(packageDir, key), input]),
	);
	for (const path of reached) {
		for (const edge of byPath.get(path)?.imports ?? []) {
			if (kinds.includes(edge.kind)) {
				reached.add(resolve(packageDir, edge.path));
			}
		}
	}
	return reached;
}

// `crust --help` and `crust --version` must not run the build and publish code: the commands import
// it on use, which the one-file bundle keeps as a lazy initializer, run only when the command runs.
it.skipIf(!which("bun"))("the crust CLI reaches its build and publish code only on use", () => {
	const metafile = join(outDir, "meta.json");
	const result = spawnSync(
		"bun",
		[
			"build",
			"src/cli.ts",
			"--target=bun",
			"--outfile",
			join(outDir, "cli.js"),
			`--metafile=${metafile}`,
		],
		{ cwd: packageDir, encoding: "utf8", timeout: 30_000 },
	);
	expect(result.status, result.stderr).toBe(0);
	const inputs = (JSON.parse(readFileSync(metafile, "utf8")) as { inputs: MetafileInputs }).inputs;
	const atStartup = reach(inputs, "src/cli.ts", ["import-statement"]);
	const onUse = reach(inputs, "src/cli.ts", ["import-statement", "dynamic-import"]);
	for (const file of ["src/build.ts", "src/publish.ts", "src/distribute.ts"]) {
		const path = resolve(packageDir, file);
		expect(onUse.has(path), file).toBe(true);
		expect(atStartup.has(path), file).toBe(false);
	}
});
