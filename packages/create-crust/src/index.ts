import { Crust, artifactPath } from "@crustjs/core";
import type { PackageManager } from "@crustjs/create";
import type { BuildOptions } from "@crustjs/crust";
import { didYouMean, help, nextSteps, version } from "@crustjs/extensions";
import {
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/utils/installed-command-name";
import type { JsonObject } from "@crustjs/utils/json";
import { resolveUserPath } from "@crustjs/utils/path";
import { shellQuote } from "@crustjs/utils/process";

// Default imports: `bin` points at the source, which Node runs as it is, and Node gives a JSON
// module no named exports. The build embeds each file whole (about 6 kB in all).
import corePkg from "../../core/package.json" with { type: "json" };
import crustPkg from "../../crust/package.json" with { type: "json" };
import { BUN_TARGETS, NODE_TARGETS } from "../../crust/src/targets.ts";
import extensionsPkg from "../../extensions/package.json" with { type: "json" };
import testingPkg from "../../testing/package.json" with { type: "json" };
import pkg from "../package.json" with { type: "json" };

type Runtime = "bun" | "node";
type Artifact = NonNullable<BuildOptions["artifact"]>;

// ────────────────────────────────────────────────────────────────────────────
// Generated files
// ────────────────────────────────────────────────────────────────────────────

/** `templates` is a crust.include directory staged next to this bundle. */
function readTemplate(path: string): string {
	return process
		.getBuiltinModule("node:fs")
		.readFileSync(artifactPath(`templates/${path}`), "utf8");
}

function json(value: unknown): string {
	return `${JSON.stringify(value, null, "\t")}\n`;
}

/**
 * The files `templates/base` cannot hold as they are. The bundle inlines the sibling
 * package.json and target table imports, so scaffolded projects pin the Crust versions
 * and release targets from the build that produced create-crust.
 */
function projectFiles(
	name: string,
	runtime: Runtime,
	artifact: Artifact,
	packageManager: PackageManager,
) {
	const crust: JsonObject = { runtime, artifact };
	if (artifact === "binary") {
		// A binary release ships exactly crust.targets; users trim the list to their platforms.
		crust.targets = [...{ bun: BUN_TARGETS, node: NODE_TARGETS }[runtime].targets];
	}
	const manifest: JsonObject = {
		$schema: "./node_modules/@crustjs/crust/schema/package.json",
		name,
		version: "0.0.0",
		// `crust publish` publishes `.crust/`; refuse a stray `npm publish` of the build input.
		private: true,
		type: "module",
		description: "A CLI built with Crust",
		crust,
		bin: { [name]: "src/cli.ts" },
		scripts: {
			dev: { bun: "bun run src/cli.ts", node: "node src/cli.ts" }[runtime],
			build: "crust build",
			release: "crust build && crust publish",
			// A binary's launcher is a Node script that runs the binary built for this machine.
			start: `${artifact === "binary" ? "node" : runtime} .crust/root/bin/${name}.js`,
			// Early Node 24 releases' default pattern skips .ts files.
			test: { bun: "bun test", node: 'node --test "src/**/*.test.ts"' }[runtime],
			"check:types": "tsc --noEmit",
		},
	};
	// The oldest runtime Crust supports, which `crust build` also holds its compiler to.
	manifest.engines = { [runtime]: corePkg.engines[runtime] };
	manifest.dependencies = {
		"@crustjs/core": `^${corePkg.version}`,
		"@crustjs/extensions": `^${extensionsPkg.version}`,
	};
	const devDependencies: JsonObject = {
		"@crustjs/crust": `^${crustPkg.version}`,
		"@crustjs/testing": `^${testingPkg.version}`,
		// The runtime's types for the oldest major `engines` allows, not for whichever is newest.
		[`@types/${runtime}`]: corePkg.engines[runtime].replace(">=", "^"),
		typescript: "^7.0.2",
	};
	if (runtime === "node" && artifact === "binary") {
		// Crust builds Node binaries with the project's own tsdown, at the versions it pins.
		devDependencies["@tsdown/exe"] = crustPkg.devDependencies["@tsdown/exe"];
		devDependencies.tsdown = crustPkg.devDependencies.tsdown;
	}
	manifest.devDependencies = devDependencies;
	const tsconfig = {
		compilerOptions: {
			lib: ["ESNext"],
			types: [runtime],
			target: "ESNext",
			// Node runs the source as written, with the types stripped: tsc has to resolve imports and
			// reject syntax as Node does. Bun resolves like a bundler and compiles any TypeScript.
			...(runtime === "node"
				? { module: "NodeNext", moduleResolution: "NodeNext", erasableSyntaxOnly: true }
				: { module: "Preserve", moduleResolution: "bundler" }),
			moduleDetection: "force",
			allowImportingTsExtensions: true,
			verbatimModuleSyntax: true,
			noEmit: true,
			strict: true,
			skipLibCheck: true,
			noFallthroughCasesInSwitch: true,
			noUncheckedIndexedAccess: true,
		},
		include: ["src"],
	};
	const readme = new Map([
		["name", name],
		["runtime", runtime],
		["artifact", artifact],
		["run", `${packageManager} run`],
		["install", `${packageManager} install`],
	]);
	return {
		"package.json": json(manifest),
		"tsconfig.json": json(tsconfig),
		// The template only substitutes values: `<%~ it.name %>` and the like, with no logic.
		"README.md": readTemplate("README.md").replaceAll(
			/<%~ it\.(\w+) %>/g,
			(tag, key: string) => readme.get(key) ?? tag,
		),
		"src/app.ts": readTemplate("base/src/app.ts").replace(
			'new Crust("my-cli"',
			`new Crust(${JSON.stringify(name)}`,
		),
		// package.json `bin` points at the source, so a linked command starts the runtime itself.
		"src/cli.ts": readTemplate("base/src/cli.ts").replace(
			"#!/usr/bin/env node",
			`#!/usr/bin/env ${runtime}`,
		),
	};
}

// ────────────────────────────────────────────────────────────────────────────
// Validation
// ────────────────────────────────────────────────────────────────────────────

// The resolved basename is spliced into package.json (`name`, `bin` key, `start`
// script path) and a quoted TS string, whatever its origin: positional argument,
// prompt, or the cwd. This is interpolation safety, not full npm-name validation.
function validateProjectName(name: string): void {
	if (!isInstalledCommandName(name)) {
		throw new Error(
			`Project name ${JSON.stringify(name)} is not safe for the generated project.\n  The directory basename becomes the package and command name: use ${INSTALLED_COMMAND_NAME_RULE}.`,
		);
	}
}

// The prompt accepts a directory path like the positional; only its basename is checked.
function validateProjectDirectory(path: string): void {
	if (!path) {
		throw new Error("Project directory cannot be empty");
	}
	validateProjectName(process.getBuiltinModule("node:path").basename(resolveUserPath(path)));
}

// ────────────────────────────────────────────────────────────────────────────
// Command definition
// ────────────────────────────────────────────────────────────────────────────

export const app = new Crust("create-crust", {
	description: pkg.description,
	version: pkg.version,
})
	.extend(version(), didYouMean(), nextSteps(), help())
	.flags({
		runtime: {
			type: "string",
			choices: ["bun", "node"],
			description: 'Runtime to develop and build for ("bun" or "node")',
		},
		artifact: {
			type: "string",
			choices: ["package", "binary"],
			description: "Build output: runtime package or standalone binary",
		},
		install: {
			type: "boolean",
			negatable: true,
			description: "Install dependencies after scaffolding (--no-install to skip)",
		},
		git: {
			type: "boolean",
			negatable: true,
			description: "Initialize a git repository after scaffolding (--no-git to skip)",
		},
		overwrite: {
			type: "boolean",
			negatable: true,
			description:
				"Overwrite the destination directory if it already exists (--no-overwrite to abort)",
		},
	})
	.args({
		name: "directory",
		type: "path",
		description: "Project directory to scaffold into",
	})
	.action(async ({ args, ctx, flags, stdout, stderr }) => {
		// Loaded here, not at the top, so --help and --version do not load them.
		const { canPrompt, confirm, input, select } = await import("@crustjs/prompts");
		const { detectPackageManager, isInGitRepo, runSteps, scaffold } =
			await import("@crustjs/create");
		const { spinner } = await import("@crustjs/progress");
		const { existsSync, readdirSync } = process.getBuiltinModule("node:fs");
		const { basename, dirname, isAbsolute, relative } = process.getBuiltinModule("node:path");

		// ── Collect all prompts before any file operations ──────────────
		// This ensures a mid-prompt Ctrl+C won't leave partially scaffolded files.

		const resolvedDir =
			args.directory ??
			resolveUserPath(
				await input({
					message: "Project directory",
					default: "my-cli",
					validate: validateProjectDirectory,
				}),
			);
		const isCwd = resolvedDir === process.cwd();
		const name = basename(resolvedDir);
		validateProjectName(name);

		// Ask before writing into an existing destination. The cwd always exists,
		// so it only needs confirmation when non-empty; any other directory
		// prompts whenever it already exists.
		const needsOverwriteConfirm = isCwd
			? readdirSync(resolvedDir).length > 0
			: existsSync(resolvedDir);
		let overwrite = false;
		if (needsOverwriteConfirm) {
			overwrite = await confirm({
				message: isCwd
					? "Current directory is not empty. Overwrite conflicting files?"
					: `Directory "${name}" already exists. Overwrite?`,
				default: false,
				initial: flags.overwrite,
			});
			if (!overwrite) {
				// Answering no at the prompt is a choice, not a failure. Where no prompt can ask, it
				// took its default.
				if (flags.overwrite === undefined && canPrompt()) {
					stdout("Aborted.");
					return;
				}
				throw new Error(
					`${isCwd ? "The current directory is not empty" : `Directory "${name}" already exists`}. Pass --overwrite to write into it.`,
				);
			}
		}

		const runtime = await select<Runtime>({
			message: "Runtime",
			choices: [
				{
					label: "Bun (recommended)",
					value: "bun",
					hint: "Bun APIs and TypeScript execution",
				},
				{
					label: "Node.js",
					value: "node",
					hint: "Node.js APIs and ecosystem",
				},
			],
			default: "bun",
			initial: flags.runtime,
		});
		const artifact = await select<Artifact>({
			message: "Build output",
			choices: [
				{
					label: "Standalone binary",
					value: "binary",
					hint: "Embeds the runtime; users need no separate JavaScript runtime",
				},
				{
					label: "Runtime package",
					value: "package",
					hint: "JavaScript bundle; requires the selected runtime installed",
				},
			],
			default: runtime === "node" ? "package" : "binary",
			initial: flags.artifact,
		});
		const installDeps = await confirm({
			message: "Install dependencies?",
			default: true,
			initial: flags.install,
		});

		// Skip git init prompt if already inside a git repository. Git cannot run
		// in a directory scaffold has not created yet, so probe the nearest
		// existing ancestor (resolvedDir itself for "." or overwrite).
		let gitCheckDir = resolvedDir;
		while (!existsSync(gitCheckDir) && dirname(gitCheckDir) !== gitCheckDir) {
			gitCheckDir = dirname(gitCheckDir);
		}
		const alreadyInRepo = isInGitRepo(gitCheckDir);
		const initGit = alreadyInRepo
			? false
			: await confirm({
					message: "Initialize a git repository?",
					default: true,
					initial: flags.git,
				});

		// ── Execute all file operations after prompts are done ──────────

		// Run by path, no package manager is named: use the one that comes with the runtime.
		const packageManager = detectPackageManager(resolvedDir) ?? (runtime === "bun" ? "bun" : "npm");
		// Scaffolding produces no console output, so it is safe inside a spinner.
		await spinner({
			message: "Scaffolding project...",
			task: () =>
				scaffold({
					copy: artifactPath("templates/base"),
					dest: resolvedDir,
					write: projectFiles(name, runtime, artifact, packageManager),
					conflict: overwrite ? "overwrite" : "abort",
				}),
		});

		if (installDeps) {
			await runSteps([{ type: "install", packageManager }], resolvedDir, { stderr });
		}

		if (initGit) {
			await spinner({
				message: "Initializing git repository...",
				task: () =>
					runSteps([{ type: "git-init", commit: "chore: initial commit" }], resolvedDir, {
						stderr,
					}),
			});
		}

		stdout(`\nCreated ${name}!`);
		const steps = await ctx.nextSteps;
		if (!isCwd) {
			const fromCwd = relative(process.cwd(), resolvedDir);
			const outsideCwd = isAbsolute(fromCwd) || fromCwd.startsWith("..");
			const target = outsideCwd ? resolvedDir : `./${fromCwd}`;
			// cmd.exe has no single quotes; a Windows path cannot contain a double quote.
			const word = process.platform === "win32" ? `"${target}"` : shellQuote(target);
			steps.add(`cd ${word}`);
		}
		if (!installDeps) {
			steps.add(`${packageManager} install`);
		}
		steps.add(`${packageManager} run dev`);
		steps.add(`${packageManager} run build`);
	});
