import { execFileSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isStringArray, parseJsonText } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../packages/crust/tests/bounded-process.ts";

let root: string;
let artifacts: string;
let script: string;
const names = ["@fixture/library", "@fixture/platform-a", "@fixture/platform-b", "@fixture/cli"];

function writeArchive(
	file: string,
	manifest: { name: string; version: string; tag?: string; publishConfig?: { tag: string } },
) {
	const source = mkdtempSync(join(root, "archive-"));
	mkdirSync(join(source, "package"));
	writeFileSync(join(source, "package", "package.json"), JSON.stringify(manifest));
	execFileSync("tar", ["-czf", file, "-C", source, "package"]);
}

const publisher = join(import.meta.dirname, "publish-packages.mjs");

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "crust-publisher-test-"));
});

function setupUpload() {
	artifacts = join(root, "artifacts");
	mkdirSync(artifacts);
	mkdirSync(join(root, "bin"));
	script = join(root, "publish-packages.mjs");
	// Upload must work without workspace source, staging trees, or node_modules.
	copyFileSync(publisher, script);
	writeFileSync(join(root, "registry.json"), "[]");
	writeFileSync(join(root, "calls.jsonl"), "");
	const packages = names.map((name, index) => {
		const file = `${index}.tgz`;
		writeArchive(join(artifacts, file), { name, version: "1.0.0" });
		return { name, version: "1.0.0", file };
	});
	writeFileSync(join(artifacts, "packages.json"), JSON.stringify(packages));
	const npm = join(root, "bin", "npm");
	writeFileSync(
		npm,
		`#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.CALLS, JSON.stringify(args) + "\\n");
const published = JSON.parse(readFileSync(process.env.REGISTRY, "utf8"));
if (args[0] === "config") {
	// Real npm reports the ambient configuration.
	const real = Bun.spawnSync([Bun.which("npm", { PATH: process.env.REAL_PATH }), ...args]);
	process.stdout.write(real.stdout);
	process.stderr.write(real.stderr);
	process.exit(real.exitCode);
} else if (args[0] === "view") {
	if (process.env.VIEW_ERROR) {
		console.log(JSON.stringify({ error: { code: process.env.VIEW_ERROR } }));
		process.exit(1);
	}
	if (process.env.EMPTY_VIEW) process.exit(0);
	if (published.includes(args[1].replace(/@1\\.0\\.0$/, ""))) {
		console.log(JSON.stringify("1.0.0"));
	} else {
		console.log(JSON.stringify({ error: { code: "E404" } }));
		process.exit(1);
	}
} else if (args[0] === "publish") {
	// As npm does, an ambient dry-run setting skips the upload and exits 0.
	if (process.env.npm_config_dry_run === "true" && !args.includes("--dry-run=false")) process.exit(0);
	const name = JSON.parse(Bun.spawnSync(["tar", "-xzOf", args[1], "package/package.json"]).stdout.toString()).name;
	if (name === process.env.FAIL_PACKAGE) {
		console.error("Upload failed: " + name);
		process.exit(1);
	}
	published.push(name);
	writeFileSync(process.env.REGISTRY, JSON.stringify(published));
} else {
	throw new Error("Unexpected npm operation: " + args[0]);
}
`,
	);
	chmodSync(npm, 0o755);
}

afterEach(async () => {
	await reapBoundedProcesses();
	rmSync(root, { recursive: true, force: true });
});

function run(env: Record<string, string> = {}, flags: Array<string> = []) {
	return runBoundedProcess("bun", [script, "--publish-dir", artifacts, ...flags], {
		cwd: root,
		env: {
			// npm reads npm_config_* case-insensitively; only the test's own settings may apply.
			...Object.fromEntries(
				Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key)),
			),
			PATH: `${join(root, "bin")}:${process.env.PATH}`,
			REGISTRY: join(root, "registry.json"),
			CALLS: join(root, "calls.jsonl"),
			REAL_PATH: process.env.PATH,
			// No developer npmrc may set the tag under test.
			npm_config_userconfig: join(root, "npmrc"),
			npm_config_globalconfig: join(root, "global-npmrc"),
			...env,
		},
		timeout: 4000,
	});
}

function calls(): Array<Array<string>> {
	return readFileSync(join(root, "calls.jsonl"), "utf8")
		.trim()
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const argv = parseJsonText(line);
			if (!isStringArray(argv)) {
				throw new Error(`Expected a recorded npm call to be an array of strings, got ${line}`);
			}
			return argv;
		});
}

describe("repository release upload", () => {
	beforeEach(setupUpload);

	it("preflights the full cohort, resumes partial uploads, and succeeds when nothing remains", async () => {
		const first = await run({ FAIL_PACKAGE: "@fixture/platform-b" });
		expect(first.exitCode).not.toBe(0);
		expect(first.stderr).toContain("Upload failed: @fixture/platform-b");
		expect(calls().map((args) => args[0])).toEqual([
			"config",
			"view",
			"view",
			"view",
			"view",
			"publish",
			"publish",
			"publish",
		]);
		expect(JSON.parse(readFileSync(join(root, "registry.json"), "utf8"))).toEqual(
			names.slice(0, 2),
		);

		writeFileSync(join(root, "calls.jsonl"), "");
		// An ambient dry-run setting must not turn the upload into a no-op, nor an ambient force
		// lift npm's refusal to move latest backwards.
		const retry = await run({ npm_config_dry_run: "true", npm_config_force: "true" });
		expect(retry.exitCode, retry.stderr).toBe(0);
		const uploads = calls().filter((args) => args[0] === "publish");
		expect(uploads.map((args) => args[1])).toEqual([
			join(artifacts, "2.tgz"),
			join(artifacts, "3.tgz"),
		]);
		for (const args of uploads) {
			expect(args).toContain("--ignore-scripts");
			expect(args).toContain("--force=false");
			expect(args).toContain("--registry=https://registry.npmjs.org");
			expect(args).toContain("--@fixture:registry=https://registry.npmjs.org");
			// An explicit --tag, even latest, would lift npm's refusal to move latest backwards.
			expect(args.some((arg) => arg.startsWith("--tag"))).toBe(false);
		}
		expect(JSON.parse(readFileSync(join(root, "registry.json"), "utf8"))).toEqual(names);

		writeFileSync(join(root, "calls.jsonl"), "");
		expect((await run()).exitCode).toBe(0);
		expect(calls().map((args) => args[0])).toEqual(["config", "view", "view", "view", "view"]);
	});

	it("aborts before upload when preflight returns E401", async () => {
		const result = await run({ VIEW_ERROR: "E401" });
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Could not check @fixture/library@1.0.0");
		expect(calls().map((args) => args[0])).toEqual(["config", "view"]);
	});

	it("rejects ambiguous successful preflight output", async () => {
		const result = await run({ EMPTY_VIEW: "1" });
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Inconclusive npm lookup");
		expect(calls().map((args) => args[0])).toEqual(["config", "view"]);
	});

	it("preflights a dry run without uploading", async () => {
		expect((await run({}, ["--dry-run"])).exitCode).toBe(0);
		expect(calls().map((args) => args[0])).toEqual(["config", "view", "view", "view", "view"]);
	});

	it.each([
		["next", {}],
		["latest", {}],
		// npm's JSON listing has no `tag = ` line to find.
		["next", { npm_config_json: "true" }],
	])("refuses an ambient npm tag of %s (%o) before any registry request", async (tag, output) => {
		const result = await run({ npm_config_tag: tag, ...output });
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("npm's default tag");
		expect(calls().map((args) => args[0])).toEqual(["config"]);
	});

	it("accepts npm's long config listing, which prints the default tag", async () => {
		const result = await run({ npm_config_long: "true" }, ["--dry-run"]);
		expect(result.exitCode, result.stderr).toBe(0);
	});

	it.each([
		["another package", { name: "@fixture/other", version: "1.0.0" }, "does not contain"],
		["another version", { name: "@fixture/cli", version: "2.0.0" }, "does not contain"],
		["a tag", { name: "@fixture/cli", version: "1.0.0", tag: "next" }, "npm's default tag"],
		[
			"a publishConfig tag",
			{ name: "@fixture/cli", version: "1.0.0", publishConfig: { tag: "latest" } },
			"npm's default tag",
		],
	])("rejects a tarball packing %s before any registry request", async (_, manifest, message) => {
		writeArchive(join(artifacts, "3.tgz"), manifest);
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain(message);
		expect(calls()).toEqual([]);
	});

	it("rejects a tarball with a second manifest npm would read as the root one", async () => {
		// npm strips each entry's first path component, so other/package.json also lands on package.json.
		const source = mkdtempSync(join(root, "archive-"));
		for (const [dir, name] of [
			["package", "@fixture/cli"],
			["other", "@fixture/other"],
		] as const) {
			mkdirSync(join(source, dir));
			writeFileSync(join(source, dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
		}
		execFileSync("tar", ["-czf", join(artifacts, "3.tgz"), "-C", source, "package", "other"]);
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("exactly one package/package.json");
		expect(calls()).toEqual([]);
	});

	it("rejects an unreadable tarball before any registry request", async () => {
		writeFileSync(join(artifacts, "3.tgz"), "@fixture/cli");
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("3.tgz");
		expect(calls()).toEqual([]);
	});

	it("validates every artifact before any registry request", async () => {
		rmSync(join(artifacts, "3.tgz"));
		symlinkSync(join(artifacts, "0.tgz"), join(artifacts, "3.tgz"));
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Release artifact must be a regular file");
		expect(calls()).toEqual([]);
	});

	it("rejects escaped artifact paths and conflicting modes", async () => {
		writeFileSync(
			join(artifacts, "packages.json"),
			JSON.stringify([{ name: "@fixture/library", version: "1.0.0", file: "../outside.tgz" }]),
		);
		const escaped = await run();
		expect(escaped.exitCode).not.toBe(0);
		expect(escaped.stderr).toContain("Invalid release inventory");
		const conflicting = await run({}, ["--pack-dir", artifacts]);
		expect(conflicting.exitCode).not.toBe(0);
		expect(conflicting.stderr).toContain("Choose --pack-dir");
		expect(calls()).toEqual([]);
	});
});

type PackageManifest = {
	name: string;
	version?: string;
	private?: boolean;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	files?: Array<string>;
};

const writeJson = (path: string, manifest: PackageManifest) => {
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, JSON.stringify(manifest));
};

function preparePack(publishSource = "") {
	const workspace = join(root, "workspace");
	const pack = join(root, "pack");
	const entry = join(workspace, "scripts", "publish-packages.mjs");
	mkdirSync(join(workspace, "scripts"), { recursive: true });
	copyFileSync(publisher, entry);
	mkdirSync(join(workspace, "packages", "crust", "src"), { recursive: true });
	writeFileSync(join(workspace, "packages", "crust", "src", "publish.ts"), publishSource);
	writeFileSync(join(workspace, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
	return {
		workspace,
		pack,
		runPack: () =>
			runBoundedProcess("bun", [entry, "--pack-dir", pack], { cwd: workspace, timeout: 4000 }),
	};
}

describe("repository release pack", () => {
	it("packs public pnpm workspace packages in dependency order with the workspace LICENSE", async () => {
		const { workspace, pack, runPack } = preparePack();
		writeFileSync(join(workspace, "LICENSE"), "fixture license");
		writeJson(join(workspace, "package.json"), { name: "fixture-root", private: true });
		writeJson(join(workspace, "packages", "lib", "package.json"), {
			name: "@fixture/lib",
			version: "1.0.0",
		});
		writeJson(join(workspace, "packages", "app", "package.json"), {
			name: "@fixture/app",
			version: "1.0.0",
			dependencies: { "@fixture/lib": "workspace:^" },
			files: ["dist"],
		});
		writeJson(join(workspace, "packages", "private", "package.json"), {
			name: "@fixture/private",
			private: true,
		});

		// pnpm pack resolves workspace: ranges from the installed workspace.
		const install = await runBoundedProcess("pnpm", ["install"], {
			cwd: workspace,
			timeout: 4000,
		});
		expect(install.exitCode, install.stderr).toBe(0);
		const result = await runPack();
		expect(result.exitCode, result.stderr).toBe(0);
		expect(JSON.parse(readFileSync(join(pack, "packages.json"), "utf8"))).toEqual([
			{ name: "@fixture/lib", version: "1.0.0", file: "0.tgz" },
			{ name: "@fixture/app", version: "1.0.0", file: "1.tgz" },
		]);
		const extracted = join(root, "extracted");
		mkdirSync(extracted);
		const untar = await runBoundedProcess("tar", ["-xzf", join(pack, "1.tgz"), "-C", extracted], {
			timeout: 4000,
		});
		expect(untar.exitCode).toBe(0);
		expect(readFileSync(join(extracted, "package", "LICENSE"), "utf8")).toBe("fixture license");
		expect(JSON.parse(readFileSync(join(extracted, "package", "package.json"), "utf8"))).toEqual({
			name: "@fixture/app",
			version: "1.0.0",
			dependencies: { "@fixture/lib": "^1.0.0" },
			files: ["dist"],
		});
		expect(existsSync(join(workspace, "packages", "app", "LICENSE"))).toBe(false);
	});

	it("publishes a peer first even if it has a devDependency on its consumer", async () => {
		const { workspace, pack, runPack } = preparePack();
		writeJson(join(workspace, "package.json"), { name: "fixture-root", private: true });
		writeJson(join(workspace, "packages/app/package.json"), {
			name: "@fixture/app",
			version: "1.0.0",
			peerDependencies: { "@fixture/lib": "^1.0.0" },
		});
		writeJson(join(workspace, "packages/lib/package.json"), {
			name: "@fixture/lib",
			version: "1.0.0",
			devDependencies: { "@fixture/app": "workspace:*" },
		});
		const result = await runPack();
		expect(result.exitCode, result.stderr).toBe(0);
		expect(JSON.parse(readFileSync(join(pack, "packages.json"), "utf8"))).toEqual([
			{ name: "@fixture/lib", version: "1.0.0", file: "0.tgz" },
			{ name: "@fixture/app", version: "1.0.0", file: "1.tgz" },
		]);
	});

	it.each([
		{
			problem: "duplicate names",
			a: { name: "lib" },
			b: { name: "lib" },
			message: "Duplicate public workspace package",
		},
		{
			problem: "a cycle",
			a: { name: "a", dependencies: { b: "workspace:^" } },
			b: { name: "b", dependencies: { a: "workspace:^" } },
			message: "Publish dependency cycle:",
		},
	])("refuses $problem before writing the inventory", async ({ a, b, message }) => {
		const { workspace, pack, runPack } = preparePack();
		writeJson(join(workspace, "packages/a/package.json"), { ...a, version: "1.0.0" });
		writeJson(join(workspace, "packages/b/package.json"), { ...b, version: "1.0.0" });
		const result = await runPack();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain(message);
		expect(existsSync(join(pack, "packages.json"))).toBe(false);
	});

	it("refuses a binary stage that lacks a crust.targets target, as crust publish does", async () => {
		// The real stage checks; the staged packages are not read, so only those checks can reject the stage.
		const { workspace, runPack } = preparePack(
			`export { assertStageMatchesProject, readPublishManifest } from ${JSON.stringify(join(import.meta.dirname, "..", "packages", "crust", "src", "publish.ts"))};\nexport const validatePublishManifest = () => [];\n`,
		);
		const cli = join(workspace, "packages", "cli");
		mkdirSync(join(cli, ".crust"), { recursive: true });
		writeFileSync(
			join(cli, "package.json"),
			JSON.stringify({
				name: "@fixture/cli",
				version: "1.0.0",
				scripts: { release: "crust publish" },
				crust: { artifact: "binary", targets: ["bun-linux-x64", "bun-darwin-arm64"] },
			}),
		);
		// What `crust build --target bun-linux-x64` stages.
		writeFileSync(
			join(cli, ".crust", "manifest.json"),
			JSON.stringify({
				version: "1.0.0",
				runtime: "bun",
				artifact: "binary",
				root: { name: "@fixture/cli", dir: "root", bins: ["cli"] },
				packages: [
					{
						target: "linux-x64",
						name: "@fixture/cli-linux-x64",
						dir: "linux-x64",
						os: "linux",
						cpu: "x64",
						bins: { cli: "bin/cli-bun-linux-x64" },
					},
				],
				publishOrder: ["linux-x64", "root"],
			}),
		);
		const result = await runPack();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Stage is incomplete");
		expect(result.stderr).toContain("bun-darwin-arm64");
	});

	it("refuses a manifest whose private field is not a boolean, instead of skipping its package", async () => {
		const { workspace, runPack } = preparePack();
		mkdirSync(join(workspace, "packages", "lib"));
		writeFileSync(
			join(workspace, "packages", "lib", "package.json"),
			JSON.stringify({ name: "@fixture/lib", version: "1.0.0", private: "false" }),
		);
		const result = await runPack();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("a boolean private field");
	});
});
