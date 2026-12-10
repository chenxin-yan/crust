import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// ────────────────────────────────────────────────────────────────────────────
// Packed-package isolation — a consumer that installs only the peers each
// entry point declares must be able to import it at runtime and typecheck it
// with `skipLibCheck: false`:
//   `.`              needs @crustjs/core only
//   `./interactive`  needs @crustjs/core only (no prompts)
// plus the runtime deps of this package and that peer (@crustjs/utils, @crustjs/style).
// Real `pnpm pack` tarballs are extracted into a temp dir outside the
// workspace so workspace symlinks cannot mask a missing peer.
// ────────────────────────────────────────────────────────────────────────────

const repoRoot = resolve(import.meta.dirname, "../../..");
const testingPkg = resolve(import.meta.dirname, "..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");

const CONSUMER = `import { Crust } from "@crustjs/core";
import { captureExecute, type CapturedExecute } from "@crustjs/testing";
import {
	encodeKey,
	type InteractiveRun,
	runInteractive,
	type Key,
} from "@crustjs/testing/interactive";

const captured: CapturedExecute = await captureExecute(
	new Crust("packed").action(({ stdout }) => stdout("packed-root-ok")),
	[],
);
if (captured.exitCode !== 0 || captured.stdout !== "packed-root-ok\\n") {
	throw new Error(JSON.stringify(captured));
}
console.log("packed-root-ok");

const run: InteractiveRun = runInteractive(
	new Crust("packed").action(({ stderr }) => stderr("Hello, Ada!")),
	[],
);
await run.waitFor(/Hello, Ada!/);
await run.done;
const enter: Key = "return";
if (encodeKey(enter) !== "\\r") throw new Error("encodeKey");
console.log("packed-interactive-ok");
`;

let workRoot: string;
const tarballs = new Map<string, string>();

function pack(name: string): void {
	const result = spawnSync(
		"pnpm",
		["pack", "--ignore-scripts", "--json", "--pack-destination", join(workRoot, "packs")],
		{ cwd: join(repoRoot, "packages", name), timeout: 60_000 },
	);
	if (result.status !== 0) {
		throw new Error(`pnpm pack failed for ${name}:\n${result.stderr.toString()}`);
	}
	// `pnpm pack --json` reports the tarball path as `filename`.
	const packed: unknown = JSON.parse(result.stdout.toString());
	if (
		typeof packed !== "object" ||
		packed === null ||
		!("filename" in packed) ||
		typeof packed.filename !== "string"
	) {
		throw new Error(`pnpm pack reported no tarball for ${name}:\n${result.stdout.toString()}`);
	}
	const { filename } = packed;
	expect(filename).toMatch(/\.tgz$/);
	tarballs.set(name, filename);
}

function createConsumer(): string {
	const dir = join(workRoot, "consumer");
	const modules = join(dir, "node_modules");
	for (const [name, tarball] of tarballs) {
		const dest = join(modules, "@crustjs", name);
		mkdirSync(dest, { recursive: true });
		const untar = spawnSync("tar", ["-xzf", tarball, "-C", dest, "--strip-components=1"], {
			timeout: 30_000,
		});
		if (untar.status !== 0) {
			throw new Error(`tar failed for ${name}:\n${untar.stderr.toString()}`);
		}
	}
	writeFileSync(join(dir, "consumer.ts"), CONSUMER);
	writeFileSync(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				module: "esnext",
				moduleResolution: "bundler",
				target: "esnext",
				lib: ["esnext"],
				types: [join(repoRoot, "node_modules/@types/node")],
				strict: true,
				noEmit: true,
				skipLibCheck: false,
			},
			include: ["consumer.ts"],
		}),
	);
	return dir;
}

function run(file: string, args: Array<string>, cwd: string) {
	const result = spawnSync(file, args, { cwd, timeout: 60_000 });
	return {
		stderr: result.stderr.toString(),
		stdout: result.stdout.toString(),
		status: result.status,
	};
}

beforeAll(() => {
	// Mirrors core's declaration-emission fallback: never rebuild an existing dist
	// (sibling tests import it in parallel); build only on a fresh checkout.
	if (!existsSync(join(testingPkg, "dist/index.d.ts"))) {
		const build = spawnSync("bun", ["run", "build"], { cwd: testingPkg, timeout: 120_000 });
		if (build.status !== 0) {
			throw new Error(
				`testing build failed:\n${build.stdout.toString()}\n${build.stderr.toString()}`,
			);
		}
	}
	workRoot = mkdtempSync(join(tmpdir(), "crust-testing-packed-"));
	mkdirSync(join(workRoot, "packs"));
	for (const name of ["utils", "core", "style", "testing"]) {
		pack(name);
	}
});

afterAll(() => {
	rmSync(workRoot, { recursive: true, force: true });
});

describe("packed @crustjs/testing", () => {
	it("root and interactive entries run and typecheck with core but no prompts", () => {
		const dir = createConsumer();
		expect(run("bun", ["consumer.ts"], dir)).toEqual({
			stderr: "",
			stdout: "packed-root-ok\npacked-interactive-ok\n",
			status: 0,
		});
		expect(run(tscBin, ["-p", "."], dir)).toEqual({ stderr: "", stdout: "", status: 0 });
	});
});
