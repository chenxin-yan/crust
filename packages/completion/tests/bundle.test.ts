import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

// The shipped artifact: bundles `name` from the built package as a CLI that imports it would.
function bundle(name: string, define: ReadonlyArray<string> = []): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-completion-bundle-"));
	try {
		const entry = join(dir, "entry.ts");
		const outfile = join(dir, "out.js");
		writeFileSync(
			entry,
			`import { ${name} } from ${JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"))};\nconsole.log(${name});\n`,
		);
		const result = spawnSync(
			"bun",
			["build", entry, "--target=node", "--minify", ...define, "--outfile", outfile],
			{ encoding: "utf8", timeout: 30_000 },
		);
		if (result.status !== 0) {
			throw new Error(`bundle failed:\n${result.stderr}`);
		}
		return readFileSync(outfile, "utf8");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

it("bundles one shell's renderer without the other shells' templates", () => {
	const code = bundle("renderBashCompletion");
	expect(code).toContain("_init_completion");
	expect(code).not.toContain("compdef");
	expect(code).not.toContain("complete -c");
	expect(code).not.toContain("Register-ArgumentCompleter");
});

it("leaves the build hook out of a Crust-built bundle", () => {
	expect(bundle("completion")).toContain("completions/");
	expect(bundle("completion", ["--define", 'process.env.CRUST_INTERNAL_BUILD="1"'])).not.toContain(
		"completions/",
	);
});
