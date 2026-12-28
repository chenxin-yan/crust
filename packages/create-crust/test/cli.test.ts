import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { BUN_TARGET_NAMES, NODE_TARGET_NAMES } from "@crustjs/cli/metadata";
import { parseJsonText } from "@crustjs/utils/json";
import type { RunProcessResult } from "@crustjs/utils/process";
import { withEnv } from "crustjs/testing";
import { runInteractive } from "crustjs/testing/interactive";
import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import crustPackage from "../../crust/package.json";
import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../../crust/test/support/bounded-process.ts";
import frameworkPackage from "../../crustjs/package.json";
import packageJson from "../package.json";
import { app } from "../src/index.ts";
import { jsonObject, jsonString, readJsonObject } from "./support/helpers.ts";

const packageRoot = resolve(import.meta.dirname, "..");
const builtCliPath = join(packageRoot, ".crust", "root", "bin", "create-crust.js");
const tempRoots: Array<string> = [];

function makeTempRoot(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `${label}-`));
	tempRoots.push(dir);
	return dir;
}

async function runCreateCrust(
	args: Array<string>,
	options?: { cwd?: string; entrypoint?: string; userAgent?: string },
): Promise<RunProcessResult> {
	const env = { ...process.env };
	delete env.npm_config_user_agent;
	if (options?.userAgent !== "") {
		env.npm_config_user_agent = options?.userAgent ?? "npm/11.0.0";
	}
	return runBoundedProcess("node", [options?.entrypoint ?? builtCliPath, ...args], {
		cwd: options?.cwd ?? packageRoot,
		env,
		// Below the 30s test timeout, so a hung CLI fails with its output.
		timeout: 20_000,
	});
}

afterEach(async () => {
	await reapBoundedProcesses();
	for (const root of tempRoots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

// Each `tsconfig.json` the Quick Start's manual setup shows: one for Bun, one for Node.js.
const quickStartTsconfigs = Array.from(
	readFileSync(
		resolve(packageRoot, "../../apps/docs/content/docs/quick-start.mdx"),
		"utf8",
	).matchAll(/```json title="tsconfig\.json"\r?\n(.*?)```/gs),
	([, text = ""]) => jsonObject(parseJsonText(text)),
);

const expectManifest = (text: string, runtime: string, artifact: string, aot = false) => {
	const name = "my-cli";
	const pkg = jsonObject(parseJsonText(text));
	expect(text).toBe(`${JSON.stringify(pkg, null, "\t")}\n`);
	expect(pkg).toMatchObject({
		$schema: "./node_modules/@crustjs/cli/schema/package.json",
		name,
		// `crust publish` publishes `.crust/`; refuse a stray `npm publish` of the build input.
		private: true,
		bin: { [name]: "src/cli.ts" },
		scripts: {
			dev: { bun: "bun run src/cli.ts", node: "node src/cli.ts" }[runtime],
			build: artifact === "binary" ? "crust build --target host" : "crust build",
			release: "crust publish",
			// A binary's Node launcher runs the binary built for this machine.
			start: `${artifact === "binary" ? "node" : runtime} .crust/root/bin/${name}.js`,
			test: { bun: "bun test", node: 'node --test "src/**/*.test.ts"' }[runtime],
		},
		devDependencies: {
			"@crustjs/cli": `^${crustPackage.version}`,
			[`@types/${runtime}`]: { bun: "^1.4.0", node: "^24" }[runtime],
		},
		engines: { [runtime]: jsonString(frameworkPackage, "engines", runtime) },
	});
	expect(jsonObject(pkg, "scripts")["build:release"]).toBe(
		artifact === "package" ? undefined : aot ? "crust build --target host" : "crust build",
	);
	expect(pkg.dependencies).toEqual({ crustjs: `^${frameworkPackage.version}` });
	// Only a Node binary needs the backend Crust builds it with, at the versions Crust pins.
	const { tsdown, "@tsdown/exe": tsdownExe } = crustPackage.devDependencies;
	const devDependencies = jsonObject(pkg, "devDependencies");
	expect([devDependencies.tsdown, devDependencies["@tsdown/exe"]]).toEqual(
		runtime === "node" && artifact === "binary" ? [tsdown, tsdownExe] : [undefined, undefined],
	);
	const targets = runtime === "bun" ? BUN_TARGET_NAMES : NODE_TARGET_NAMES;
	expect(pkg.crust).toEqual(
		artifact === "package"
			? { runtime, artifact }
			: aot
				? { runtime, artifact, targets, aot: true }
				: { runtime, artifact, targets },
	);
};

async function scaffoldWithGitInto(heldFiles: Array<string>): Promise<string> {
	const projectDir = join(makeTempRoot("create-crust-git-existing"), "existing-cli");
	mkdirSync(projectDir);
	for (const file of heldFiles) {
		writeFileSync(join(projectDir, file), "mine", "utf8");
	}
	const result = await runCreateCrust([
		projectDir,
		"--runtime",
		"bun",
		"--no-install",
		"--git",
		"--overwrite",
	]);
	expect(result.exitCode, result.stderr).toBe(0);
	return projectDir;
}

const git = (cwd: string, ...args: Array<string>) =>
	runBoundedProcess("git", args, { cwd, timeout: 10_000 });

describe("create-crust CLI", () => {
	beforeAll(() => {
		if (!existsSync(builtCliPath)) {
			throw new Error(
				`Built CLI not found at ${builtCliPath}. Run pnpm test in this package to stage the CLI before testing.`,
			);
		}
	});

	it("counts only successful scaffolds and honors the build CLI's saved preference", async () => {
		const cwd = makeTempRoot("create-usage");
		const env = {
			...process.env,
			XDG_CONFIG_HOME: cwd,
			XDG_STATE_HOME: cwd,
			APPDATA: cwd,
			LOCALAPPDATA: cwd,
			CRUST_TELEMETRY: "",
			DO_NOT_TRACK: "",
			CRUST_TELEMETRY_DEBUG: "1",
			NO_UPDATE_NOTIFIER: "1",
			CI: "",
		};
		const run = (...args: Array<string>) =>
			runBoundedProcess(process.execPath, args, { cwd, env, timeout: 5000 });
		const create = (dir: string) =>
			run(builtCliPath, dir, "--runtime", "node", "--no-install", "--no-git");
		const first = await create("telemetry");
		expect(first.exitCode, first.stderr).toBe(0);
		const events = first.stderr
			.split("\n")
			.filter((line) => line.startsWith("{"))
			.map((line) => parseJsonText(line));
		expect(events).toEqual([
			{ event: "project_created", version: packageJson.version, ci: false },
			{ event: "monthly_active_installation" },
		]);
		const failed = await create("telemetry");
		expect(failed.exitCode).toBe(1);
		expect(failed.stderr).not.toContain('"event":');
		const disable = await run(
			join(packageRoot, "../crust/.crust/root/bin/crust.js"),
			"telemetry",
			"disable",
		);
		expect(disable.exitCode, disable.stderr).toBe(0);
		const second = await create("private-project");
		expect(second.exitCode, second.stderr).toBe(0);
		expect(second.stderr).not.toContain('"event":');
	}, 30_000);

	it.each([
		["bun", "binary"],
		["node", "package"],
	])(
		"scaffolds a %s project with the default %s artifact non-interactively",
		async (runtime, artifact) => {
			const projectDir = join(makeTempRoot("create-crust-cli"), "my-cli");

			const result = await runCreateCrust([
				projectDir,
				"--runtime",
				runtime,
				"--no-install",
				"--no-git",
			]);

			expect(result.exitCode).toBe(0);
			expect(result.stderr).not.toContain("Error:");
			expect(result.stdout).toContain("Created my-cli!");
			expect(result.stderr).toContain("Next steps:\n  cd ");
			expect(result.stderr).toContain("npm run dev");
			expectManifest(readFileSync(join(projectDir, "package.json"), "utf8"), runtime, artifact);
			const tsconfig = readJsonObject(join(projectDir, "tsconfig.json"));
			const compilerOptions = jsonObject(tsconfig, "compilerOptions");
			expect(compilerOptions.types).toEqual([runtime]);
			// Node runs the source with its types stripped; tsc resolves and rejects as Node does.
			expect([compilerOptions.moduleResolution, compilerOptions.erasableSyntaxOnly]).toEqual(
				runtime === "node" ? ["NodeNext", true] : ["bundler", undefined],
			);
			// The Quick Start's manual setup shows the same project; the scaffold may add stricter options.
			const manual = quickStartTsconfigs.find(
				(shown) => JSON.stringify(jsonObject(shown, "compilerOptions").types) === `["${runtime}"]`,
			);
			expect(manual, `the Quick Start shows no tsconfig.json for ${runtime}`).toBeDefined();
			expect(tsconfig).toMatchObject(manual ?? {});
			const cli = readFileSync(join(projectDir, "src", "cli.ts"), "utf8");
			// `bin` points at the source, so the linked command needs the runtime's shebang.
			expect(cli.startsWith(`#!/usr/bin/env ${runtime}\n`)).toBe(true);
			expect(cli).toContain("await execute(app);");
			const appSource = readFileSync(join(projectDir, "src", "app.ts"), "utf8");
			expect(appSource).toContain('export const app = defineCommand("my-cli"');
			expect(appSource).toContain("description: pkg.description");
			expect(appSource).toContain("version: pkg.version");
			expect(appSource).toContain('import pkg from "../package.json" with { type: "json" };');
			const test = readFileSync(join(projectDir, "src", "app.test.ts"), "utf8");
			expect(test).toContain("captureExecute(app,");
			const gitignore = readFileSync(join(projectDir, ".gitignore"), "utf8").split(/\r?\n/);
			expect(gitignore).toContain("node_modules");
			expect(gitignore).toContain(".crust");
			const readme = readFileSync(join(projectDir, "README.md"), "utf8");
			expect(readme).toContain("# my-cli");
			expect(readme).toContain("npm run dev");
			expect(readme).toContain("npm run release");
			expect(readme).not.toContain("bun run");
			expect(existsSync(join(projectDir, "node_modules"))).toBe(false);
			expect(existsSync(join(projectDir, ".git"))).toBe(false);
		},
		30_000,
	);

	it("uses the destination lockfile for instructions before installation", async () => {
		const projectDir = join(makeTempRoot("create-crust-lockfile"), "my-cli");
		mkdirSync(projectDir);
		writeFileSync(join(projectDir, "pnpm-lock.yaml"), "");

		const result = await runCreateCrust([
			projectDir,
			"--runtime",
			"node",
			"--overwrite",
			"--no-install",
			"--no-git",
		]);

		expect(result.exitCode).toBe(0);
		expect(result.stderr).toContain("  pnpm install\n  pnpm run dev");
		expect(readFileSync(join(projectDir, "README.md"), "utf8")).toContain("pnpm run dev");
	});

	// Run by path, as in `node create-crust.js`: no package manager sets a user agent.
	it.each([
		["bun", "bun"],
		["node", "npm"],
	])(
		"uses the %s runtime's package manager when none is detected",
		async (runtime, pm) => {
			const projectDir = join(makeTempRoot("create-crust-runtime-pm"), "other-cli");

			const result = await runCreateCrust(
				[projectDir, "--runtime", runtime, "--no-install", "--no-git"],
				{ userAgent: "" },
			);

			expect(result.exitCode, result.stderr).toBe(0);
			expect(result.stderr).toContain(`  ${pm} install\n  ${pm} run dev`);
			expect(readFileSync(join(projectDir, "README.md"), "utf8")).toContain(`${pm} run test`);
			expect(readFileSync(join(projectDir, "src", "app.ts"), "utf8")).toContain(
				'defineCommand("other-cli"',
			);
		},
		30_000,
	);

	it.each(["bundle", "source"])(
		"finds %s templates through a .bin entry in another package root",
		async (mode) => {
			// npx and bun x run the CLI via <cache>/node_modules/.bin/create-crust, so process.argv[1]
			// walks up to the cache's package.json, not to create-crust's own package root.
			const tempRoot = makeTempRoot("create-crust-shim");
			const binDir = join(tempRoot, "node_modules", ".bin");
			mkdirSync(binDir, { recursive: true });
			writeFileSync(join(tempRoot, "package.json"), '{"name":"launcher-cache"}', "utf8");
			const shim = join(binDir, mode === "source" ? "create-crust" : "create-crust.mjs");
			if (mode === "source") {
				symlinkSync(join(packageRoot, "src", "cli.ts"), shim, "file");
			} else {
				writeFileSync(shim, `await import(${JSON.stringify(pathToFileURL(builtCliPath).href)});\n`);
			}
			const projectDir = join(tempRoot, "my-cli");

			const result = await runCreateCrust(
				[projectDir, "--runtime", "bun", "--no-install", "--no-git"],
				{ cwd: tempRoot, entrypoint: shim },
			);

			expect(result.stderr).not.toContain("to copy does not exist");
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toContain("Created my-cli!");
			expect(existsSync(join(projectDir, "src", "cli.ts"))).toBe(true);
			const pkg = readJsonObject(join(projectDir, "package.json"));
			expect(jsonObject(pkg, "scripts").dev).toBe("bun run src/cli.ts");
		},
		30_000,
	);

	for (const runtime of ["bun", "node"]) {
		it.each(["package", "binary"])(
			`scaffolds ${runtime} with explicit artifact %s`,
			async (artifact) => {
				const projectDir = join(makeTempRoot("create-crust-artifact"), "my-cli");
				const result = await runCreateCrust([
					projectDir,
					"--runtime",
					runtime,
					"--artifact",
					artifact,
					"--no-install",
					"--no-git",
				]);
				expect(result.exitCode, result.stderr).toBe(0);
				expectManifest(readFileSync(join(projectDir, "package.json"), "utf8"), runtime, artifact);
				const readme = readFileSync(join(projectDir, "README.md"), "utf8");
				expect(readme).toContain(`Runtime: **${runtime}**`);
				expect(readme).toContain(`Build output: **${artifact}**`);
				expect(readme).not.toContain("<%");
				expect(readme).toContain("npm is optional");
				const matrix = join(projectDir, ".github/workflows/release-aot.yml.example");
				const bunBinary = runtime === "bun" && artifact === "binary";
				expect(existsSync(matrix)).toBe(bunBinary);
				expect(readme.includes("release-aot.yml.example")).toBe(bunBinary);
				expect(existsSync(join(projectDir, ".github/workflows/release-aot.yml"))).toBe(false);
			},
		);
	}

	it.each(["--aot", "--no-aot"])("scaffolds Bun binaries with %s", async (flag) => {
		const dir = join(makeTempRoot("create-crust-mode"), "my-cli");
		const result = await runCreateCrust([
			dir,
			"--runtime",
			"bun",
			flag,
			"--no-install",
			"--no-git",
		]);
		expect(result.exitCode, result.stderr).toBe(0);
		expectManifest(
			readFileSync(join(dir, "package.json"), "utf8"),
			"bun",
			"binary",
			flag === "--aot",
		);
	});

	it.each([
		["node", "binary"],
		["node", "package"],
		["bun", "package"],
	])("rejects --aot before writing a %s %s", async (runtime, artifact) => {
		const dir = join(makeTempRoot("create-crust-mode"), "my-cli");
		const result = await runCreateCrust([
			dir,
			"--runtime",
			runtime,
			"--artifact",
			artifact,
			"--aot",
			"--no-install",
			"--no-git",
		]);
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("--aot requires");
		expect(existsSync(dir)).toBe(false);
	});

	it("offers Bytecode and experimental AOT for Bun binaries", async () => {
		const dir = join(makeTempRoot("create-crust-mode"), "my-cli");
		const { argv } = process;
		process.argv = [argv[0] ?? "", join(packageRoot, "src", "cli.ts")];
		try {
			const terminal = runInteractive(app, [dir, "--no-install", "--no-git"]);
			await terminal.waitFor(/Runtime/);
			expect(terminal.screen()).not.toContain("recommended");
			terminal.keys("enter");
			await terminal.waitFor(/Build output/);
			terminal.keys("enter");
			await terminal.waitFor(/Compilation mode/);
			expect(terminal.screen()).toContain("Bytecode");
			expect(terminal.screen()).toContain("AOT (experimental)");
			terminal.keys("down", "enter");
			expect((await terminal.done).exitCode).toBe(0);
		} finally {
			process.argv = argv;
		}
		expectManifest(readFileSync(join(dir, "package.json"), "utf8"), "bun", "binary", true);
	});

	it("rejects an unknown --runtime before writing anything", async () => {
		const projectDir = join(makeTempRoot("create-crust-unknown-runtime"), "my-cli");

		const result = await runCreateCrust([
			projectDir,
			"--runtime",
			"python",
			"--no-install",
			"--no-git",
		]);

		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("Invalid value for --runtime. Expected one of: bun, node");
		expect(existsSync(projectDir)).toBe(false);
	}, 30_000);

	it.each(["--help", "-h"])(
		"prints usage for %s without scaffolding",
		async (flag) => {
			const tempRoot = makeTempRoot("create-crust-help");

			const result = await runCreateCrust([flag], { cwd: tempRoot });

			expect(result.exitCode, result.stderr).toBe(0);
			expect(result.stdout).toContain("Usage:");
			expect(result.stdout).toContain("--runtime");
			expect(readdirSync(tempRoot)).toEqual([]);
		},
		30_000,
	);

	it("prints its version for --version", async () => {
		const result = await runCreateCrust(["--version"]);

		expect(result.exitCode, result.stderr).toBe(0);
		expect(result.stdout).toContain(packageJson.version);
	}, 30_000);

	// The basename becomes the package name, bin key, and a quoted TS string, so
	// positional input must meet the same command-name contract as the prompt.
	it("rejects an unsafe project directory basename before writing anything", async () => {
		const dirName = 'bad"name';
		const tempRoot = makeTempRoot("create-crust-bad-name");
		const projectDir = join(tempRoot, dirName);

		const result = await runCreateCrust([
			projectDir,
			"--runtime",
			"node",
			"--no-install",
			"--no-git",
		]);

		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain(
			`Error: Project name ${JSON.stringify(dirName)} is not safe for the generated project.`,
		);
		expect(existsSync(projectDir)).toBe(false);
	}, 30_000);

	// The basename is also the npm package name, which `crust build` checks.
	it.each([
		["MyCLI", "mycli"],
		["http", "my-cli"],
	])(
		"rejects a project directory basename npm refuses, %j, before writing anything",
		async (dirName, suggestion) => {
			const projectDir = join(makeTempRoot("create-crust-npm-name"), dirName);

			const result = await runCreateCrust([projectDir, "--no-install", "--no-git"]);

			expect(result.exitCode).toBe(1);
			expect(result.stderr).toContain(
				`Error: Project name ${JSON.stringify(dirName)} is not a name npm accepts for a new package.\n  The directory basename becomes the npm package name: try ${JSON.stringify(suggestion)}.`,
			);
			expect(existsSync(projectDir)).toBe(false);
		},
		30_000,
	);

	it('rejects "." in a directory whose name npm refuses before writing anything', async () => {
		const projectDir = join(makeTempRoot("create-crust-npm-name-dot"), "http");
		mkdirSync(projectDir);

		const result = await runCreateCrust([".", "--no-install", "--no-git"], { cwd: projectDir });

		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain('Error: Project name "http" is not a name npm accepts');
		expect(readdirSync(projectDir)).toEqual([]);
	}, 30_000);

	it("refuses a directory npm refuses at the prompt", async () => {
		const tempRoot = makeTempRoot("create-crust-npm-name-prompt");
		const terminal = runInteractive(app, ["--runtime", "bun", "--no-install", "--no-git"]);
		await terminal.waitFor(/Project directory/);
		terminal.type(join(tempRoot, "http"));
		terminal.keys("enter");
		await terminal.waitFor(/Project name "http" is not a name npm accepts/);
		terminal.keys("ctrl+c");

		expect((await terminal.done).exitCode).toBe(130);
		expect(readdirSync(tempRoot)).toEqual([]);
	});

	it("requires a Git decision outside a repository before writing without a terminal", async () => {
		const root = makeTempRoot("create-crust-no-git-choice");
		const projectDir = join(root, "my-cli");
		const result = await withEnv(
			{
				...process.env,
				GIT_DIR: undefined,
				GIT_WORK_TREE: undefined,
				GIT_CEILING_DIRECTORIES: resolve(root, ".."),
			},
			() => runCreateCrust([projectDir, "--runtime", "bun", "--no-install"]),
		);

		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain("interactive terminal");
		expect(existsSync(projectDir)).toBe(false);
	}, 30_000);

	it.each([[["--no-overwrite"]], [[]]])(
		"fails without writing when the destination exists, given %j",
		async (flags) => {
			const tempRoot = makeTempRoot("create-crust-no-overwrite");
			const projectDir = join(tempRoot, "existing-cli");
			mkdirSync(projectDir, { recursive: true });
			writeFileSync(join(projectDir, "sentinel.txt"), "keep me", "utf8");

			const result = await runCreateCrust([
				projectDir,
				"--runtime",
				"bun",
				"--no-install",
				"--no-git",
				...flags,
			]);

			expect(result.exitCode).toBe(1);
			expect(result.stdout).toBe("");
			expect(result.stderr).toContain(
				'Directory "existing-cli" already exists. Pass --overwrite to write into it.',
			);
			expect(readFileSync(join(projectDir, "sentinel.txt"), "utf8")).toBe("keep me");
			expect(existsSync(join(projectDir, "package.json"))).toBe(false);
		},
		30_000,
	);

	it("ends without an error when the overwrite prompt is answered no", async () => {
		const projectDir = join(makeTempRoot("create-crust-declined"), "existing-cli");
		mkdirSync(projectDir);
		writeFileSync(join(projectDir, "sentinel.txt"), "keep me", "utf8");
		const terminal = runInteractive(
			app,
			[projectDir, "--runtime", "bun", "--no-install", "--no-git"],
			{ env: { DO_NOT_TRACK: "", CRUST_TELEMETRY: "1", CRUST_TELEMETRY_DEBUG: "1", CI: "1" } },
		);
		await terminal.waitFor(/already exists\. Overwrite\?/);
		terminal.keys("enter");

		const result = await terminal.done;
		expect(result).toMatchObject({ exitCode: 0, stdout: "Aborted.\n" });
		expect(result.stderr).not.toContain("project_created");
		expect(readdirSync(projectDir)).toEqual(["sentinel.txt"]);
	});

	it("fails when the current directory is not empty and --overwrite is not passed", async () => {
		// mkdtemp's random suffix has capitals, which npm refuses in the name "." scaffolds.
		const tempRoot = join(makeTempRoot("create-crust-dot-non-empty"), "dot-cli");
		mkdirSync(tempRoot);
		writeFileSync(join(tempRoot, "sentinel.txt"), "keep me", "utf8");

		const result = await runCreateCrust([".", "--runtime", "bun", "--no-install", "--no-git"], {
			cwd: tempRoot,
		});

		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain(
			"The current directory is not empty. Pass --overwrite to write into it.",
		);
		expect(readFileSync(join(tempRoot, "sentinel.txt"), "utf8")).toBe("keep me");
		expect(existsSync(join(tempRoot, "package.json"))).toBe(false);
	}, 30_000);

	it("scaffolds into a non-empty current directory when --overwrite is passed", async () => {
		const tempRoot = join(makeTempRoot("create-crust-dot-overwrite"), "dot-cli");
		mkdirSync(tempRoot);
		writeFileSync(join(tempRoot, "package.json"), '{"name":"old"}', "utf8");

		const result = await runCreateCrust(
			[".", "--runtime", "bun", "--no-install", "--no-git", "--overwrite"],
			{ cwd: tempRoot },
		);

		expect(result.exitCode).toBe(0);
		expect(result.stderr).not.toContain("Error:");
		expect(existsSync(join(tempRoot, "src", "cli.ts"))).toBe(true);
		const pkg = readJsonObject(join(tempRoot, "package.json"));
		expect(pkg.name).toBe("dot-cli");
	}, 30_000);

	it('scaffolds into an empty current directory given "." without prompting', async () => {
		const tempRoot = join(makeTempRoot("create-crust-dot-empty"), "dot-cli");
		mkdirSync(tempRoot);

		const result = await runCreateCrust([".", "--runtime", "bun", "--no-install", "--no-git"], {
			cwd: tempRoot,
		});

		expect(result.exitCode).toBe(0);
		expect(result.stderr).not.toContain("Error:");
		expect(existsSync(join(tempRoot, "package.json"))).toBe(true);
		expect(result.stderr).toContain("Next steps:\n  npm install\n");
		expect(result.stderr).not.toContain("  cd ");
	}, 30_000);

	// Windows always double-quotes the target and joins it with a backslash.
	it.each(
		process.platform === "win32"
			? [
					["nested-cli", '"./nested-cli"'],
					["my apps/nested-cli", String.raw`"./my apps\nested-cli"`],
				]
			: [
					["nested-cli", "./nested-cli"],
					["./nested-cli", "./nested-cli"],
					["my apps/nested-cli", "'./my apps/nested-cli'"],
				],
	)(
		"prints a cd step for %j as %j",
		async (directory, cdTarget) => {
			const tempRoot = makeTempRoot("create-crust-cd-step");

			const result = await runCreateCrust(
				[directory, "--runtime", "bun", "--no-install", "--no-git"],
				{ cwd: tempRoot },
			);

			expect(result.exitCode, result.stderr).toBe(0);
			expect(result.stderr).toContain(`  cd ${cdTarget}\n`);
		},
		30_000,
	);

	// Missing intermediate directories must not hide the enclosing repository.
	it("skips git initialization for a destination with missing parents inside a repository, even when --git is passed", async () => {
		const tempRoot = makeTempRoot("create-crust-git-repo");
		const repoRoot = join(tempRoot, "repo");
		const projectDir = join(repoRoot, "missing-parent", "inside-repo-cli");
		mkdirSync(repoRoot, { recursive: true });

		const gitInit = await git(repoRoot, "init");
		expect(gitInit.exitCode).toBe(0);

		const result = await runCreateCrust([projectDir, "--runtime", "bun", "--no-install", "--git"]);

		expect(result.exitCode, result.stderr).toBe(0);
		expect(existsSync(join(projectDir, "package.json"))).toBe(true);
		expect(existsSync(join(projectDir, ".git"))).toBe(false);
	}, 30_000);

	it("initializes git for a destination with missing parents outside any repository", async () => {
		const tempRoot = makeTempRoot("create-crust-git-outside");
		const projectDir = join(tempRoot, "missing-parent", "outside-repo-cli");
		const probe = await git(tempRoot, "rev-parse", "--is-inside-work-tree");
		expect(probe.exitCode, "temp directory must be outside any Git repository").not.toBe(0);

		const result = await runCreateCrust([projectDir, "--runtime", "bun", "--no-install", "--git"]);

		expect(result.exitCode, result.stderr).toBe(0);
		expect(existsSync(join(projectDir, ".git"))).toBe(true);
	}, 30_000);

	it("commits the scaffold in an existing empty directory", async () => {
		const projectDir = await scaffoldWithGitInto([]);

		const committed = await git(projectDir, "ls-tree", "--name-only", "HEAD");
		expect(committed.stdout.split("\n")).toContain("package.json");
	}, 30_000);

	// Files that were there before belong to the user: they stay out of the index and history.
	it("initializes git without staging or committing in a directory that held files", async () => {
		const projectDir = await scaffoldWithGitInto(["notes.txt"]);

		// Git for Windows prints forward slashes: compare the directories, not the spellings.
		const topLevel = (await git(projectDir, "rev-parse", "--show-toplevel")).stdout.trim();
		expect(realpathSync(topLevel)).toBe(realpathSync(projectDir));
		expect((await git(projectDir, "ls-files")).stdout).toBe("");
		expect((await git(projectDir, "rev-parse", "--verify", "HEAD")).exitCode).not.toBe(0);
	}, 30_000);

	it("keeps a file written into the destination while the prompts were open out of git", async () => {
		const projectDir = join(makeTempRoot("create-crust-git-late-file"), "existing-cli");
		mkdirSync(projectDir);
		// From source, artifactPath finds the templates from the entrypoint's package.
		const { argv } = process;
		process.argv = [argv[0] ?? "", join(packageRoot, "src", "cli.ts")];
		try {
			const terminal = runInteractive(app, [
				projectDir,
				"--artifact",
				"package",
				"--no-install",
				"--git",
				"--overwrite",
			]);
			await terminal.waitFor(/Runtime/);
			writeFileSync(join(projectDir, "notes.txt"), "mine", "utf8");
			terminal.keys("enter");

			expect((await terminal.done).exitCode).toBe(0);
		} finally {
			process.argv = argv;
		}
		expect(readFileSync(join(projectDir, "notes.txt"), "utf8")).toBe("mine");
		expect((await git(projectDir, "ls-files")).stdout).toBe("");
		expect((await git(projectDir, "rev-parse", "--verify", "HEAD")).exitCode).not.toBe(0);
	}, 30_000);
});
