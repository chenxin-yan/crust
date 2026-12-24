import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	copyFileSync,
	globSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../packages/crust/test/support/bounded-process.ts";

let root: string;
let artifacts: string;
let script: string;
const names = ["@fixture/library", "@fixture/platform-a", "@fixture/platform-b", "@fixture/cli"];

function writeArchive(
	file: string,
	manifest: { name: string; version: string; tag?: string; publishConfig?: { tag?: string } },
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
	mkdirSync(join(artifacts, "packages"), { recursive: true });
	mkdirSync(join(root, "bin"));
	script = join(root, "publish-packages.mjs");
	// Upload must work without workspace source, staging trees, or node_modules.
	copyFileSync(publisher, script);
	writeFileSync(join(root, "registry.json"), "[]");
	writeFileSync(join(root, "calls.jsonl"), "");
	const releases = names.map((name, index) => {
		const path = `packages/${index}.tgz`;
		const file = join(artifacts, path);
		writeArchive(file, { name, version: "1.0.0" });
		const integrity = "sha256-" + createHash("sha256").update(readFileSync(file)).digest("base64");
		return {
			kind: "publish",
			name,
			version: "1.0.0",
			tag: "latest",
			access: "public",
			tarball: { path, integrity },
		};
	});
	writeFileSync(
		join(artifacts, "publish-plan.json"),
		JSON.stringify({
			version: 1,
			plan: [releases.slice(0, 1), releases.slice(1, 3), releases.slice(3)],
		}),
	);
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

	it("accepts the installed Changesets pack format in the install-free upload job", async () => {
		const repo = join(import.meta.dirname, "..");
		const pkg = parseJsonText(readFileSync(join(repo, "packages/utils/package.json"), "utf8"));
		if (!isJsonObject(pkg)) {
			throw new Error("Expected the utils manifest");
		}
		const plan = join(root, "plan.json");
		const release = {
			name: pkg.name,
			version: pkg.version,
			kind: "publish",
			access: "public",
			tag: "latest",
		};
		writeFileSync(plan, JSON.stringify({ version: 1, plan: [[release]] }));
		artifacts = join(root, "packed");
		const pack = await runBoundedProcess(
			"pnpm",
			["exec", "changeset", "pack", "--from-publish-plan", plan, "--out-dir", artifacts],
			{ cwd: repo, timeout: 15_000 },
		);
		expect(pack.exitCode, pack.stdout + pack.stderr).toBe(0);
		const result = await run({}, ["--dry-run"]);
		expect(result.exitCode, result.stderr).toBe(0);
		expect(calls().map((args) => args[0])).toEqual(["config", "view"]);
	}, 20_000);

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
			join(artifacts, "packages", "2.tgz"),
			join(artifacts, "packages", "3.tgz"),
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
		writeArchive(join(artifacts, "packages", "3.tgz"), manifest);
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
		execFileSync("tar", [
			"-czf",
			join(artifacts, "packages", "3.tgz"),
			"-C",
			source,
			"package",
			"other",
		]);
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("exactly one package/package.json");
		expect(calls()).toEqual([]);
	});

	it("rejects an unreadable tarball before any registry request", async () => {
		writeFileSync(join(artifacts, "packages", "3.tgz"), "@fixture/cli");
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("3.tgz");
		expect(calls()).toEqual([]);
	});

	it("validates every artifact before any registry request", async () => {
		rmSync(join(artifacts, "packages", "3.tgz"));
		symlinkSync(join(artifacts, "packages", "0.tgz"), join(artifacts, "packages", "3.tgz"));
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Release artifact must be a regular file");
		expect(calls()).toEqual([]);
	});

	it("rejects a different tarball even when its name and version still match", async () => {
		writeArchive(join(artifacts, "packages", "3.tgz"), {
			name: "@fixture/cli",
			version: "1.0.0",
			publishConfig: {},
		});
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Integrity mismatch");
		expect(calls()).toEqual([]);
	});

	it("rejects paths outside the downloaded packages directory", async () => {
		const path = join(artifacts, "publish-plan.json");
		const plan = readFileSync(path, "utf8");
		writeFileSync(path, plan.replace("packages/3.tgz", "packages/../outside.tgz"));
		const result = await run();
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Invalid release inventory");
		expect(calls()).toEqual([]);
	});
});

describe("repository release pack", () => {
	it("uses one public package per workspace and stages each CLI at its publish directory", () => {
		const repo = join(import.meta.dirname, "..");
		const seen = new Set<string>();
		for (const path of globSync("packages/*/package.json", { cwd: repo })) {
			const pkg = parseJsonText(readFileSync(join(repo, path), "utf8"));
			if (!isJsonObject(pkg) || typeof pkg.name !== "string") {
				throw new Error(path);
			}
			if (pkg.private === true) {
				continue;
			}
			expect([undefined, false], path).toContain(pkg.private);
			expect(seen.has(pkg.name), path).toBe(false);
			seen.add(pkg.name);
			if (!pkg.crust) {
				continue;
			}
			// Changesets packs one tarball per workspace. A binary stage would need platform packages too.
			expect(pkg.crust, path).toMatchObject({ artifact: "package" });
			expect(pkg.publishConfig, path).toMatchObject({
				directory: ".crust/root",
				linkDirectory: false,
			});
		}
	});
});
