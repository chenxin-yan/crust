import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vite-plus/test";

/**
 * The bundle `crust build` makes of a CLI extended with `extension`, an expression over the
 * built package's exports. Bundling the single-file `dist/index.js` catches module-level code
 * that a bundler keeps alive; from source it would drop whole untouched files.
 */
function crustBuiltBundle(extension: string): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-skills-build-hook-"));
	try {
		const entry = join(dir, "cli.ts");
		writeFileSync(
			entry,
			`import { defineCommand, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { skills, skillFiles } from ${JSON.stringify(fileURLToPath(new URL("../../dist/skills/index.js", import.meta.url)))};
await execute(defineCommand("demo").extend(${extension}).action(() => {}));
`,
		);
		const outfile = join(dir, "cli.js");
		const result = spawnSync(
			"bun",
			[
				"build",
				"--minify",
				"--target=bun",
				"--define",
				"__CRUST_BUILT__=true",
				entry,
				"--outfile",
				outfile,
			],
			{ encoding: "utf8", timeout: 30_000 },
		);
		expect(result.status, result.stderr || result.error?.message).toBe(0);
		return readFileSync(outfile, "utf8");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const RENDERER = "How to Use This Skill";
const LINK_REPAIR = "Skipping skill link repair";

// `crust build` runs build hooks from source; a CLI it bundles should not carry the skill renderer.
it("leaves the skill renderer out of a Crust-built bundle", () => {
	const bundle = crustBuiltBundle("skills()");

	expect(bundle).toContain(LINK_REPAIR);
	expect(bundle).not.toContain(RENDERER);
});

it("leaves the renderer, the command and link repair out of a Crust-built skillFiles() bundle", () => {
	const bundle = crustBuiltBundle("skillFiles()");

	expect(bundle).not.toContain(RENDERER);
	expect(bundle).not.toContain(LINK_REPAIR);
	// The install command's agent prompt, its flags, and the agent catalogue.
	expect(bundle).not.toContain("Select agents to link");
	expect(bundle).not.toContain("Packaged skill name");
	expect(bundle).not.toContain("claude-code");
});
