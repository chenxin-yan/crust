import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

// The shipped artifact: `json()` users import NonInteractiveError only to match it, which must not
// pull in OpenTUI (about 180 KB gzip; its package does not declare itself free of side effects).
it("bundles NonInteractiveError without @opentui/core", () => {
	const dir = mkdtempSync(join(tmpdir(), "crust-tui-bundle-"));
	try {
		const entry = join(dir, "entry.ts");
		const outfile = join(dir, "out.js");
		writeFileSync(
			entry,
			`import { NonInteractiveError } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(NonInteractiveError);\n`,
		);
		const result = spawnSync(
			"bun",
			[
				"build",
				entry,
				"--target=node",
				"--minify",
				"--external",
				"@opentui/core",
				"--outfile",
				outfile,
			],
			{ encoding: "utf8", timeout: 30_000 },
		);
		if (result.status !== 0) {
			throw new Error(`bundle failed:\n${result.stderr}`);
		}
		expect(readFileSync(outfile, "utf8")).not.toContain("@opentui/core");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
