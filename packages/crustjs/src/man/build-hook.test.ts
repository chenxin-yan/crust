import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vite-plus/test";

import { defined } from "../../tests/man/helpers.ts";

// `crust build` runs build hooks from source; a CLI it bundles should not carry the page renderer.
it("leaves the page renderer out of a Crust-built bundle", () => {
	const dir = mkdtempSync(join(tmpdir(), "crust-man-build-hook-"));
	try {
		const entry = join(dir, "cli.ts");
		writeFileSync(
			entry,
			`import { Crust, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { man } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs/man")))};
await execute(new Crust("demo").extend(man()).action(({ stdout }) => stdout("ran")));
`,
		);
		const bundles = [[], ["--define", "__CRUST_BUILT__=true"]].map((define, index) => {
			const outfile = join(dir, `cli-${index}.js`);
			const result = spawnSync(
				"bun",
				["build", "--minify", "--target=bun", ...define, entry, "--outfile", outfile],
				{ encoding: "utf8", timeout: 30_000 },
			);
			expect(result.status, result.stderr || result.error?.message).toBe(0);
			return outfile;
		});
		// A section heading every page has.
		const [fromSource, built] = bundles.map((path) =>
			readFileSync(path, "utf8").includes(".Sh NAME"),
		);
		expect({ fromSource, built }).toEqual({ fromSource: true, built: false });
		const builtBundle = defined(bundles[1], "the bundle built with __CRUST_BUILT__");
		expect(spawnSync("bun", [builtBundle], { encoding: "utf8", timeout: 30_000 }).stdout).toBe(
			"ran\n",
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
