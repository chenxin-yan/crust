import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, it } from "vite-plus/test";

// A CLI that imports a prompt loads this package on every command, prompting or not. On Node
// one `Intl.Segmenter` costs about 90 M instructions and `node:readline` about 4 M (Bun: 12 M and
// 18 M): both wait until a prompt needs them. `editor()` reads `node:fs/promises` and `node:os`
// when it runs.
const entry = resolve(import.meta.dirname, "../dist/index.js");

it("importing the package creates no Intl.Segmenter and loads no node:readline, node:fs/promises or node:os (node)", () => {
	const { stdout, stderr, status } = spawnSync(
		"node",
		[
			"--input-type=module",
			"--eval",
			`let segmenters = 0;
const { Segmenter } = Intl;
Intl.Segmenter = class extends Segmenter {
	constructor(...args) {
		super(...args);
		segmenters++;
	}
};
await import(${JSON.stringify(pathToFileURL(entry).href)});
const loaded = ["readline", "fs/promises", "os"].filter((name) =>
	process.moduleLoadList.includes(\`NativeModule \${name}\`),
);
console.log(JSON.stringify({ segmenters, loaded }));
`,
		],
		{ encoding: "utf8", timeout: 5000 },
	);
	expect(stderr).toBe("");
	expect(JSON.parse(stdout)).toEqual({ segmenters: 0, loaded: [] });
	expect(status).toBe(0);
});

// The default theme is built from `@crustjs/style` at the top level; a bundle that never draws a
// prompt drops it.
it("bundles canPrompt without the default theme", () => {
	const dir = mkdtempSync(join(tmpdir(), "crust-prompts-startup-"));
	try {
		const source = join(dir, "entry.ts");
		const outfile = join(dir, "out.js");
		writeFileSync(
			source,
			`import { canPrompt } from ${JSON.stringify(entry)};\nconsole.log(canPrompt());\n`,
		);
		const result = spawnSync(
			"bun",
			["build", source, "--target=node", "--minify", "--outfile", outfile],
			{ encoding: "utf8", timeout: 30_000 },
		);
		if (result.status !== 0) {
			throw new Error(`bundle failed:\n${result.stderr}`);
		}
		expect(readFileSync(outfile, "utf8")).not.toContain("filterMatch");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
