import type { BuildOptions } from "@crustjs/cli";
import {
	BUN_TARGET_NAMES,
	isNewNpmPackageName,
	NODE_BINARY_BACKEND,
	NODE_TARGET_NAMES,
} from "@crustjs/cli/metadata";
import type { PackageManager } from "@crustjs/create";
import {
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/utils/installed-command-name";
import type { JsonObject } from "@crustjs/utils/json";
import { resolveUserPath } from "@crustjs/utils/path";
import { shellQuote } from "@crustjs/utils/process";
import { getTerminalSignal } from "@crustjs/utils/terminal";
import { artifactPath, defineCommand } from "crustjs";
import { didYouMean, help, nextSteps, telemetry, version } from "crustjs/extensions";

import { reportUsage, usageOptions } from "../../crust/src/usage.ts";
// The source bin runs on Node, which gives JSON modules no named exports.
import pkg from "../package.json" with { type: "json" };

type Runtime = "bun" | "node";
type Artifact = NonNullable<BuildOptions["artifact"]>;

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
 * The files `templates/base` cannot hold as they are. The bundle inlines the release targets
 * from `@crustjs/cli/metadata`. `crustjs`, `@crustjs/cli` and `create-crust` share a version.
 */
function projectFiles(
	name: string,
	runtime: Runtime,
	artifact: Artifact,
	aot: boolean,
	packageManager: PackageManager,
) {
	const crust: JsonObject = { runtime, artifact };
	if (artifact === "binary") {
		// A binary release ships exactly crust.targets; users trim the list to their platforms.
		crust.targets = [...{ bun: BUN_TARGET_NAMES, node: NODE_TARGET_NAMES }[runtime]];
	}
	if (aot) {
		crust.aot = true;
	}
	const hostBuild = "crust build --target host";
	const builds =
		artifact === "binary"
			? { build: hostBuild, "build:release": aot ? hostBuild : "crust build" }
			: { build: "crust build" };
	const manifest: JsonObject = {
		$schema: "./node_modules/@crustjs/cli/schema/package.json",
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
			...builds,
			release: "crust publish",
			// A binary's launcher is a Node script that runs the binary built for this machine.
			start: `${artifact === "binary" ? "node" : runtime} .crust/root/bin/${name}.js`,
			// Early Node 24 releases' default pattern skips .ts files.
			test: { bun: "bun test", node: 'node --test "src/**/*.test.ts"' }[runtime],
			"check:types": "tsc --noEmit",
		},
	};
	// The oldest runtime Crust supports, which `crust build` also holds its compiler to.
	// create-crust's engines hold Core's floor; test/cli.test.ts keeps the two equal.
	manifest.engines = { [runtime]: pkg.engines[runtime] };
	manifest.dependencies = { crustjs: `^${pkg.version}` };
	const devDependencies: JsonObject = {
		"@crustjs/cli": `^${pkg.version}`,
		// The runtime's types for the oldest major `engines` allows, not for whichever is newest.
		[`@types/${runtime}`]: pkg.engines[runtime].replace(">=", "^"),
		typescript: "^7.1.2",
	};
	if (runtime === "node" && artifact === "binary") {
		// Crust builds Node binaries with the project's own tsdown, at the versions it pins.
		devDependencies["@tsdown/exe"] = NODE_BINARY_BACKEND["@tsdown/exe"];
		devDependencies.tsdown = NODE_BINARY_BACKEND.tsdown;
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
	const run = `${packageManager} run`;
	const bunBinary = runtime === "bun" && artifact === "binary";
	let stage = `Run \`${run} build\` to stage the runtime package.`;
	if (artifact === "binary") {
		stage = aot
			? `For AOT (experimental), run \`${run} build:release\` on each target host. Transfer the stages to one runner and run \`npx crust combine stages/*\` before publishing.`
			: `Run \`${run} build:release\` to stage every target in \`crust.targets\`.`;
	}
	if (bunBinary) {
		stage +=
			"\n\nFor AOT releases, see `.github/workflows/release-aot.yml.example`. Match `crust.targets` to its matrix, commit `bun.lock`, then remove the `.example` suffix. Preview without publishing first. Before publishing, restrict the `npm` environment to release refs and require it in each npm trusted publisher. [Release setup](https://crustjs.com/docs/guide/build-and-distribution#combine-binary-builds).";
	}
	const readme = new Map([
		["name", name],
		["runtime", runtime],
		["artifact", artifact],
		["run", run],
		["stage", stage],
		["bunVersion", aot ? "1.5+" : "1.4+"],
		["install", `${packageManager} install`],
	]);
	const files = {
		"package.json": json(manifest),
		"tsconfig.json": json(tsconfig),
		// The template only substitutes values: `<%~ it.name %>` and the like, with no logic.
		"README.md": readTemplate("README.md").replaceAll(
			/<%~ it\.(\w+) %>/g,
			(tag, key: string) => readme.get(key) ?? tag,
		),
		"src/app.ts": readTemplate("base/src/app.ts").replace(
			'defineCommand("my-cli"',
			`defineCommand(${JSON.stringify(name)}`,
		),
		// package.json `bin` points at the source, so a linked command starts the runtime itself.
		"src/cli.ts": readTemplate("base/src/cli.ts").replace(
			"#!/usr/bin/env node",
			`#!/usr/bin/env ${runtime}`,
		),
	};
	if (bunBinary) {
		// Opt in by renaming: scaffolding must not install a live publishing workflow.
		return {
			...files,
			".github/workflows/release-aot.yml.example": readTemplate("release-aot.yml"),
		};
	}
	return files;
}

// The resolved basename is spliced into package.json (`name`, `bin` key, `start`
// script path) and a quoted TS string, whatever its origin: positional argument,
// prompt, or the cwd. It must be a safe command name and the npm name `crust build` accepts.
function validateProjectName(name: string): void {
	if (!isInstalledCommandName(name)) {
		throw new Error(
			`Project name ${JSON.stringify(name)} is not safe for the generated project.\n  The directory basename becomes the package and command name: use ${INSTALLED_COMMAND_NAME_RULE}.`,
		);
	}
	if (!isNewNpmPackageName(name)) {
		const lowercase = name.toLowerCase();
		const suggestion = isNewNpmPackageName(lowercase) ? lowercase : "my-cli";
		throw new Error(
			`Project name ${JSON.stringify(name)} is not a name npm accepts for a new package.\n  The directory basename becomes the npm package name: try ${JSON.stringify(suggestion)}.`,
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

// A declined overwrite also completes normally, but creates nothing.
const created = new WeakSet<AbortSignal>();
const scaffoldTelemetry = telemetry({
	...usageOptions,
	managedBy: "crust",
	async send(event, ctx) {
		const signal = getTerminalSignal();
		if (event.outcome === "completed" && signal && !signal.aborted && created.delete(signal)) {
			await reportUsage({ event: "project_created", version: pkg.version, ci: event.ci }, ctx);
		}
	},
});

export const app = defineCommand("create-crust", {
	description: pkg.description,
	version: pkg.version,
})
	.extend(version(), didYouMean(), nextSteps(), scaffoldTelemetry, help())
	.use(nextSteps)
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
		aot: {
			type: "boolean",
			negatable: true,
			description:
				"Use experimental AOT for Bun standalone binaries (Bun 1.5+; --no-aot for bytecode)",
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
	.action(async ({ args, ctx, flags, stdout, stderr, signal }) => {
		// Loaded here, not at the top, so --help and --version do not load them.
		const { canPrompt, confirm, input, select } = await import("@crustjs/prompts");
		const { detectPackageManager, isInGitRepo, runSteps, scaffold } =
			await import("@crustjs/create");
		const { spinner } = await import("@crustjs/progress");
		const { existsSync, readdirSync, statSync } = process.getBuiltinModule("node:fs");
		const pathModule = process.getBuiltinModule("node:path");

		// Prompt first so Ctrl+C leaves no partial scaffold.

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
		const name = pathModule.basename(resolvedDir);
		validateProjectName(name);

		// Ask before writing into an existing destination. The cwd always exists,
		// so it only needs confirmation when non-empty; any other directory
		// prompts whenever it already exists.
		const needsOverwriteConfirm = isCwd
			? readdirSync(resolvedDir).length > 0
			: existsSync(resolvedDir);
		let overwrite = false;
		if (needsOverwriteConfirm) {
			const ask = flags.overwrite === undefined && canPrompt();
			overwrite = ask
				? await confirm({
						message: isCwd
							? "Current directory is not empty. Overwrite conflicting files?"
							: `Directory "${name}" already exists. Overwrite?`,
						default: false,
					})
				: (flags.overwrite ?? false);
			if (!overwrite) {
				if (ask) {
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
					label: "Bun",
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
		const defaultArtifact = runtime === "node" ? "package" : "binary";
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
			default: defaultArtifact,
			initial: flags.artifact ?? (canPrompt() ? undefined : defaultArtifact),
		});
		let aot = false;
		if (runtime === "bun" && artifact === "binary") {
			aot = await select<boolean>({
				message: "Compilation mode",
				choices: [
					{ label: "Bytecode", value: false, hint: "Supports cross-compilation" },
					{ label: "AOT (experimental)", value: true, hint: "Bun 1.5+; build on each target host" },
				],
				default: false,
				initial: flags.aot ?? (canPrompt() ? undefined : false),
			});
		} else if (flags.aot) {
			throw new Error("--aot requires --runtime bun and --artifact binary.");
		}
		const installDeps = await confirm({
			message: "Install dependencies?",
			default: true,
			initial: flags.install,
		});

		// Skip git init prompt if already inside a git repository. Git cannot run
		// in a directory scaffold has not created yet, so probe the nearest
		// existing ancestor (resolvedDir itself for "." or overwrite).
		let gitCheckDir = resolvedDir;
		while (!existsSync(gitCheckDir) && pathModule.dirname(gitCheckDir) !== gitCheckDir) {
			gitCheckDir = pathModule.dirname(gitCheckDir);
		}
		const alreadyInRepo = isInGitRepo(gitCheckDir);
		const initGit = alreadyInRepo
			? false
			: await confirm({
					message: "Initialize a git repository?",
					default: true,
					initial: flags.git,
				});

		// Run by path, no package manager is named: use the one that comes with the runtime.
		const packageManager = detectPackageManager(resolvedDir) ?? (runtime === "bun" ? "bun" : "npm");
		// Read at the write, not before the prompts, which a file may arrive during. A file at the
		// destination is scaffold()'s to refuse, with its own message.
		const heldFiles =
			statSync(resolvedDir, { throwIfNoEntry: false })?.isDirectory() === true &&
			readdirSync(resolvedDir).length > 0;
		// Scaffolding produces no console output, so it is safe inside a spinner.
		await spinner({
			message: "Scaffolding project...",
			task: () =>
				scaffold({
					copy: artifactPath("templates/base"),
					dest: resolvedDir,
					write: projectFiles(name, runtime, artifact, aot, packageManager),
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
					// Files that were there before are the user's to commit, not the scaffold's.
					runSteps(
						[
							heldFiles
								? { type: "git-init" }
								: { type: "git-init", commit: "chore: initial commit" },
						],
						resolvedDir,
						{ stderr },
					),
			});
		}

		stdout(`\nCreated ${name}!`);
		const steps = await ctx.nextSteps;
		if (!isCwd) {
			const fromCwd = pathModule.relative(process.cwd(), resolvedDir);
			const outsideCwd = pathModule.isAbsolute(fromCwd) || fromCwd.startsWith("..");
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
		created.add(signal);
	});
