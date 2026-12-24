import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

import { assertCompilerSatisfiesEngines, resolveBunBuildRunner } from "../../src/compilers.ts";
import type { BuildCompiler } from "../../src/compilers.ts";
import { requireTool } from "../support/helpers.ts";

it("requires bun on PATH even when the build itself runs under Bun", () => {
	const bun = requireTool("bun");
	expect(resolveBunBuildRunner().command).toBe(bun);
	const helpers = JSON.stringify(new URL("../../src/compilers.ts", import.meta.url).href);
	const probe = spawnSync(
		bun,
		["--eval", `import { resolveBunBuildRunner } from ${helpers}; resolveBunBuildRunner();`],
		{ env: { ...process.env, PATH: "" }, encoding: "utf8", timeout: 10_000 },
	);
	expect(probe.status).toBe(1);
	expect(probe.stderr).toContain("bun was not found on PATH");
});

describe("assertCompilerSatisfiesEngines", () => {
	const compiler: BuildCompiler = {
		runtime: "bun",
		runner: { command: "/opt/bun/bin/bun", env: {} },
		version: "1.4.2",
	};
	const check = (userPackageJson: Parameters<typeof assertCompilerSatisfiesEngines>[1]) => () =>
		assertCompilerSatisfiesEngines(compiler, userPackageJson);

	it.each([
		["no engines", { name: "cli" }],
		["another runtime's engines only", { engines: { node: ">=99" } }],
		["a satisfied range", { engines: { bun: ">=1.4.0 <2" } }],
	])("accepts %s", (_label, userPackageJson) => {
		expect(check(userPackageJson)).not.toThrow();
	});

	it("rejects an unsatisfied range without substituting another compiler", () => {
		expect(check({ engines: { bun: ">=1.5.0" } })).toThrow(
			'Bun 1.4.2 (/opt/bun/bin/bun) does not satisfy package.json engines.bun ">=1.5.0".\n' +
				"  Binaries embed the selected compiler's Bun version; crust does not install or upgrade it.\n" +
				"  Put a matching bun first on PATH (e.g. with your version manager), or update package.json engines.bun.",
		);
	});

	it.each(["latest", 1.4])("rejects the malformed constraint %j", (constraint) => {
		expect(check({ engines: { bun: constraint } })).toThrow(
			`package.json engines.bun is not a valid semver range: ${JSON.stringify(constraint)}.`,
		);
	});

	it("rejects engines that is not an object", () => {
		expect(check({ engines: "bun 1.4.2" })).toThrow(
			"package.json engines must be an object of runtime version ranges.",
		);
	});
});
