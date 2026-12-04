import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { ensureDist } from "./helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// Build marker bundle — `crust build` defines `process.env.CRUST_INTERNAL_BUILD`
// as `"1"` in finished Bun/Node bundles. The snapshot subprocess protocol
// serves source entries only, so a finished bundle must compile it out and
// dispatch normally even when the protocol env var is set.
// ────────────────────────────────────────────────────────────────────────────

const corePkg = resolve(import.meta.dirname, "..");

const ENTRY_SOURCE = `import { Crust } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
await new Crust("marker-cli").action(({ stdout }) => stdout("action ran")).execute();
`;

// A program that defines a Context, and so needs the resolver the first entry is bundled without.
const CONTEXT_ENTRY_SOURCE = `import { Crust, defineContext } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const greeting = defineContext("greeting").setup(() => "from a Context");
await new Crust("context-cli")
	.provide(greeting())
	.command("greet", (greet) =>
		greet.use(greeting).action(async ({ ctx, stdout }) => stdout(await ctx.greeting)),
	)
	.execute();
`;

// A program that defines an Extension, whose builder has definition checks of its own.
const EXTENSION_ENTRY_SOURCE = `import { Crust, defineExtension } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
await new Crust("extension-cli")
	.extend(defineExtension("tagger").owns("tag"))
	.action(({ stdout }) => stdout("action ran"))
	.execute();
`;

let fixtureDir: string;

beforeAll(() => {
	ensureDist();
	fixtureDir = mkdtempSync(join(tmpdir(), "crust-build-marker-"));
	writeFileSync(join(fixtureDir, "entry.ts"), ENTRY_SOURCE);
	writeFileSync(join(fixtureDir, "context-entry.ts"), CONTEXT_ENTRY_SOURCE);
	writeFileSync(join(fixtureDir, "extension-entry.ts"), EXTENSION_ENTRY_SOURCE);
});

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

/** Bundles the entry with Bun's bundler (`bun build`, the CLI over `Bun.build`). */
function bundle(name: string, define: Record<string, string> = {}, entry = "entry.ts"): string {
	const path = join(fixtureDir, `${name}.js`);
	const defines = Object.entries(define).map(([key, value]) => `--define=${key}=${value}`);
	const result = spawnSync(
		"bun",
		["build", join(fixtureDir, entry), "--target=bun", "--minify", ...defines, "--outfile", path],
		{ encoding: "utf8", timeout: 30_000 },
	);
	if (result.status !== 0) {
		throw new Error(`bundle failed:\n${result.stderr}`);
	}
	return path;
}

function runWithSnapshotEnv(bundlePath: string, snapshotPath: string) {
	const result = spawnSync("bun", [bundlePath], {
		env: { ...process.env, CRUST_INTERNAL_SNAPSHOT_PATH: snapshotPath },
		encoding: "utf8",
		timeout: 30_000,
	});
	return { stdout: result.stdout, stderr: result.stderr, exitCode: result.status };
}

describe("finished Bun/Node bundle with the build marker", () => {
	it("compiles out the snapshot protocol and dispatches the action", () => {
		const bundlePath = bundle("marked", { "process.env.CRUST_INTERNAL_BUILD": '"1"' });
		const text = readFileSync(bundlePath, "utf8");
		expect(text).not.toContain("CRUST_INTERNAL_SNAPSHOT_PATH");
		expect(text).not.toContain("build-report.json");
		// A definition check TypeScript also makes.
		expect(text).not.toContain("omit the key instead");

		const snapshotPath = join(fixtureDir, "marked-snapshot.json");
		const { stdout, stderr, exitCode } = runWithSnapshotEnv(bundlePath, snapshotPath);
		expect(stderr).toBe("");
		expect(exitCode).toBe(0);
		expect(stdout).toContain("action ran");
		expect(existsSync(snapshotPath)).toBe(false);
	});

	it("compiles out the Extension builder's definition checks", () => {
		const bundlePath = bundle(
			"marked-extension",
			{ "process.env.CRUST_INTERNAL_BUILD": '"1"' },
			"extension-entry.ts",
		);
		// The keys `.owns()` refuses because a snapshot sets them itself.
		expect(readFileSync(bundlePath, "utf8")).not.toContain('"inherited","toJSON"');
		const result = spawnSync("bun", [bundlePath], { encoding: "utf8", timeout: 30_000 });
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("action ran\n");
	});

	it("keeps the snapshot protocol when bundled without the marker", () => {
		const bundlePath = bundle("unmarked");
		const snapshotPath = join(fixtureDir, "unmarked-snapshot.json");
		const { stdout, stderr, exitCode } = runWithSnapshotEnv(bundlePath, snapshotPath);
		expect(stderr).toBe("");
		expect(exitCode).toBe(0);
		expect(stdout).not.toContain("action ran");
		expect(JSON.parse(readFileSync(snapshotPath, "utf8"))).toMatchObject({
			meta: { name: "marker-cli" },
			hasAction: true,
		});
	});
});

describe("bundle of a program and what Core does with Contexts", () => {
	// Text only that code has: the resolver's error for a Context first read during cleanup, and
	// the availability check's for a Context nothing provides.
	const CONTEXT_TEXTS = [
		"cannot be constructed during invocation cleanup",
		"No provider for Context",
	];

	it("leaves it out when the program defines no Context", () => {
		const text = readFileSync(bundle("no-context"), "utf8");
		expect(CONTEXT_TEXTS.filter((marker) => text.includes(marker))).toEqual([]);
	});

	it("keeps it, and it resolves, when the program defines a Context", () => {
		const bundlePath = bundle("context", {}, "context-entry.ts");
		const text = readFileSync(bundlePath, "utf8");
		expect(CONTEXT_TEXTS.filter((marker) => text.includes(marker))).toEqual(CONTEXT_TEXTS);
		const result = spawnSync("bun", [bundlePath, "greet"], { encoding: "utf8", timeout: 30_000 });
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("from a Context\n");
	});
});
