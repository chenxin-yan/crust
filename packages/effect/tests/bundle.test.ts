import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

// The shipped artifact: the tagged classes and HandlerInput are built by top-level calls, which a
// bundler keeps unless they are marked pure.
it("bundles one tagged error class without the others or HandlerInput", () => {
	const dir = mkdtempSync(join(tmpdir(), "crust-effect-bundle-"));
	try {
		const entry = join(dir, "entry.ts");
		const outfile = join(dir, "out.js");
		writeFileSync(
			entry,
			`import { CrustParseError } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(CrustParseError);\n`,
		);
		const result = spawnSync(
			"bun",
			["build", entry, "--target=node", "--minify", "--outfile", outfile],
			{ encoding: "utf8", timeout: 30_000 },
		);
		if (result.status !== 0) {
			throw new Error(`bundle failed:\n${result.stderr}`);
		}
		const code = readFileSync(outfile, "utf8");
		expect(code).toContain("CrustParseError");
		for (const name of [
			"CrustDefinitionError",
			"CrustValidationError",
			"CrustCommandNotFoundError",
			"CrustEnvError",
			"CrustOutputError",
		]) {
			expect(code).not.toContain(name);
		}
		expect(code).not.toContain("@crustjs/effect/HandlerInput");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
