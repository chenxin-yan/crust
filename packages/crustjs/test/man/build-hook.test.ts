import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vite-plus/test";

// `crust build` runs build hooks from source; a CLI it bundles should not carry the page renderer.
it("leaves the page renderer out of a Crust-built bundle", () => {
	const dir = mkdtempSync(join(tmpdir(), "crust-man-build-hook-"));
	try {
		const entry = join(dir, "cli.ts");
		writeFileSync(
			entry,
			`import { defineCommand, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { man } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs/man")))};
await execute(defineCommand("demo").extend(man()).action(({ stdout }) => stdout("ran")));
`,
		);
		const bundle = (name: string, define: Array<string>): string => {
			const outfile = join(dir, `${name}.js`);
			const result = spawnSync(
				"bun",
				["build", "--minify", "--target=bun", ...define, entry, "--outfile", outfile],
				{ encoding: "utf8", timeout: 30_000 },
			);
			expect(result.status, result.stderr || result.error?.message).toBe(0);
			return outfile;
		};
		const fromSource = bundle("source", []);
		const built = bundle("built", ["--define", "__CRUST_BUILT__=true"]);
		// A section heading every page has.
		expect(readFileSync(fromSource, "utf8")).toContain(".Sh NAME");
		expect(readFileSync(built, "utf8")).not.toContain(".Sh NAME");
		const result = spawnSync("bun", [built], { encoding: "utf8", timeout: 30_000 });
		expect(result.status, result.stderr || result.error?.message).toBe(0);
		expect(result.stdout).toBe("ran\n");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
