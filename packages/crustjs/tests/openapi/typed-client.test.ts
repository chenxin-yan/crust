/**
 * @module-tag network
 */
// The inspex content mapper registers acme.openapi.jsonc in `Specs`, so `call()` is typed
// with no import and no type argument.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const framework = resolve(import.meta.dirname, "../..");
const fixture = join(import.meta.dirname, "fixtures", "typed-client");
const tsc = join("node_modules", "typescript", "bin", "tsc");

let project = "";

function run(command: string, args: ReadonlyArray<string>) {
	const result = spawnSync(command, args, { cwd: project, encoding: "utf8", timeout: 120_000 });
	if (result.error) {
		throw result.error;
	}
	return result;
}

/** `file(line): error TSxxxx` for each error tsc printed. */
function errors(output: string): Array<string> {
	return [...output.matchAll(/^(\S+)\((\d+),\d+\): error (TS\d+)/gm)].map(
		([, file, line, code]) => `${file}(${line}): ${code}`,
	);
}

describe("OpenAPI TypeScript consumers", () => {
	beforeAll(() => {
		const npm = which("npm");
		if (!npm) {
			throw new Error("npm is required to install the fixture's TypeScript versions and inspex.");
		}
		// Outside the workspace, so no workspace tsconfig or node_modules is picked up.
		project = mkdtempSync(join(tmpdir(), "crust-openapi-typed-"));
		cpSync(fixture, project, { recursive: true });
		const install = run(npm, ["install", "--no-audit", "--no-fund", "--ignore-scripts"]);
		if (install.status !== 0) {
			throw new Error(`npm install exited with ${install.status}: ${install.stderr}`);
		}
		// The workspace packages as installed: their built declarations.
		symlinkSync(framework, join(project, "node_modules", "crustjs"), "junction");
	}, 180_000);

	afterAll(() => {
		if (project !== "") {
			rmSync(project, { recursive: true, force: true });
		}
	});

	it("mounts inline service commands on the minimum supported TypeScript", () => {
		const result = run(process.execPath, [
			join("node_modules", "typescript-min", "bin", "tsc"),
			"--strict",
			"--noEmit",
			"--skipLibCheck",
			"--module",
			"preserve",
			"--target",
			"esnext",
			"inline.ts",
		]);
		expect(result.stdout + result.stderr).toBe("");
		expect(result.status).toBe(0);
	}, 120_000);

	it("types ids, inputs and results, and reports each wrong use where it is", () => {
		const result = run(process.execPath, [tsc, "--noEmit", "--runExternalCode"]);
		const lines = readFileSync(join(project, "src", "errors.ts"), "utf8").split("\n");
		const marked = lines.flatMap((line, index) =>
			line.includes("// error:") ? [`src/errors.ts(${index + 1})`] : [],
		);

		const diagnostics = errors(result.stdout);
		expect(diagnostics.map((error) => error.replace(/: TS\d+$/, ""))).toEqual(marked);
		expect(diagnostics.map((error) => error.split(": ")[1])).toEqual([
			// An unknown id is a readable argument error, not TS2589 (excessively deep).
			"TS2345",
			// "Did you mean 'expand'?"
			"TS2561",
			"TS2353",
			"TS2339",
		]);
		expect(result.stdout).not.toContain("TS2589");
	}, 120_000);

	it("compiles calls without a content mapper but leaves their results unknown", () => {
		const untyped = run(process.execPath, [tsc, "--noEmit", "-p", "tsconfig.untyped.json"]);

		// Calls compile; only reading a result field needs the mapper.
		expect(errors(untyped.stdout)).toEqual([
			"src/errors.ts(14): TS18046",
			"src/typed.ts(11): TS18046",
			"src/typed.ts(13): TS18046",
		]);
	}, 120_000);
});
