/**
 * @module-tag network
 * @module-tag mise
 */
import { spawn } from "node:child_process";
import {
	appendFileSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parseJsonText } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";

import {
	floorRuntime,
	hostTarget,
	seaNodeBinDir,
	workspaceClosure,
} from "../../crust/tests/helpers.ts";
import { isWithin } from "../../utils/src/path.ts";
import { which } from "../../utils/src/process.ts";
import { defined, jsonArray, jsonObject, jsonString, readJsonObject } from "./helpers.ts";

const repoRoot = realpathSync(resolve(import.meta.dirname, "../../.."));

/** The `.bin` shim for `name`, after checking that it resolves to `pkg`'s bin file. */
function shim(dir: string, name: string, pkg: string) {
	const path = join(dir, "node_modules/.bin", name);
	expect(realpathSync(path)).toBe(
		realpathSync(join(dir, "node_modules", pkg, "bin", `${name}.js`)),
	);
	return path;
}

describe("installed create-crust and crust (Linux/npm)", () => {
	it("packs, installs, scaffolds, builds through the root shim, and runs", async (context) => {
		context.skip(process.platform !== "linux", "The installed-tool smoke runs on Linux only.");
		const bunTarget = hostTarget();
		// Also this machine's Node target name: this smoke runs on glibc Linux only.
		const target = bunTarget?.replace(/^bun-/, "");
		if (!bunTarget || !target) {
			throw new Error("Unsupported host for installed-tool smoke.");
		}
		for (const tool of ["node", "npm", "bun", "git", "pnpm", "tar", "xz"]) {
			if (!which(tool)) {
				throw new Error(`${tool} is required on PATH.`);
			}
		}
		const seaNodeDir = seaNodeBinDir();
		if (seaNodeDir === null) {
			throw new Error("The node on PATH must be >=26 for the Node binary build.");
		}
		// The oldest Node that runs crust: the floor, 24.0.0.
		const legacyNode = floorRuntime("node");
		const base = realpathSync(process.env.RUNNER_TEMP ?? tmpdir());
		if (isWithin(repoRoot, base)) {
			throw new Error("Fixture base must be outside the workspace.");
		}
		const root = mkdtempSync(join(base, "create-crust-installed-"));
		const consumer = join(root, "tool consumer");
		const project = join(consumer, "installed-cli");
		const packs = join(root, "packs");
		const diagnostics = join(root, "diagnostics");
		for (const dir of [consumer, packs, diagnostics, join(root, "home"), join(root, "tmp")]) {
			mkdirSync(dir, { recursive: true });
		}
		const env = { ...process.env };
		for (const key of Object.keys(env)) {
			if (/^(NODE_|BUN_|CRUST_INTERNAL_|npm_config_)/i.test(key)) {
				delete env[key];
			}
		}
		Object.assign(env, {
			PATH: (process.env.PATH ?? "")
				.split(delimiter)
				.filter(
					(path) =>
						path &&
						!path.endsWith(`${sep}node_modules${sep}.bin`) &&
						!isWithin(repoRoot, resolve(path)),
				)
				.join(delimiter),
			HOME: join(root, "home"),
			XDG_CONFIG_HOME: join(root, "home", "config"),
			XDG_CACHE_HOME: join(root, "home", "cache"),
			XDG_DATA_HOME: join(root, "home", "data"),
			XDG_STATE_HOME: join(root, "home", "state"),
			TMPDIR: join(root, "tmp"),
			npm_config_cache: join(root, "npm cache"),
			npm_config_prefix: join(root, "npm prefix"),
			npm_config_userconfig: join(root, "npmrc"),
			npm_config_globalconfig: join(root, "global-npmrc"),
			NO_COLOR: "1",
		});
		// Leave headroom before the test's deadline to reap children and preserve diagnostics.
		const deadline = Date.now() + 240_000;
		async function run(
			command: Array<string>,
			cwd: string,
			expectedExit = 0,
			timeout = 30_000,
			path = env.PATH,
		) {
			const started = Date.now();
			const label = `command: ${JSON.stringify(command)}\ncwd: ${cwd}`;
			appendFileSync(join(diagnostics, "commands.log"), `${label}\n`);
			const child = spawn(defined(command[0], "a command to run"), command.slice(1), {
				cwd,
				env: { ...env, PATH: path },
				detached: true,
				stdio: ["ignore", "pipe", "pipe"],
			});
			let stdout = "";
			let stderr = "";
			let timedOut = false;
			child.stdout.on("data", (chunk) => {
				stdout += chunk;
			});
			child.stderr.on("data", (chunk) => {
				stderr += chunk;
			});
			const killGroup = () => {
				if (child.pid) {
					try {
						process.kill(-child.pid, "SIGKILL");
					} catch (error) {
						if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) {
							throw error;
						}
					}
				}
			};
			const timer = setTimeout(
				() => {
					timedOut = true;
					killGroup();
				},
				Math.max(1, Math.min(timeout, deadline - Date.now())),
			);
			try {
				const exit = await new Promise<number | null>((resolveExit, reject) => {
					child.on("error", reject);
					child.on("close", resolveExit);
				});
				const output = `exit: ${exit}; timeout: ${timedOut}; duration: ${Date.now() - started}ms\nstdout:\n${stdout}\nstderr:\n${stderr}\n`;
				appendFileSync(join(diagnostics, "commands.log"), `${output}\n`);
				if (timedOut || exit !== expectedExit) {
					throw new Error(`${label}\n${output}`);
				}
				return { stdout, stderr };
			} finally {
				clearTimeout(timer);
				killGroup();
			}
		}

		let passed = false;
		try {
			for (const tool of ["node", "npm", "bun"]) {
				await run([tool, "--version"], consumer);
			}
			const stage = join(repoRoot, "packages/crust/.crust");
			const manifest = readJsonObject(join(stage, "manifest.json"));
			const stagedPackages = jsonArray(manifest, "packages").map((pkg) => jsonObject(pkg));
			const stagedRoot = readJsonObject(join(stage, "root/package.json"));
			// A one-target stage hides npm's handling of incompatible optional packages and their bins.
			if (!stagedPackages.some((pkg) => pkg.os !== process.platform)) {
				throw new Error(
					"Build crust with `crust build` first, which stages every target in its crust.targets; a one-target stage is insufficient.",
				);
			}
			expect(stagedRoot.optionalDependencies).toEqual(
				Object.fromEntries(
					stagedPackages.map((pkg) => [jsonString(pkg, "name"), stagedRoot.version]),
				),
			);
			// The Node binary backend is the project's to install: a staged manifest that named
			// tsdown, even as an optional peer, would constrain or break installs that never use it.
			for (const dir of [
				jsonString(manifest, "root", "dir"),
				...stagedPackages.map((pkg) => jsonString(pkg, "dir")),
			]) {
				expect(readFileSync(join(stage, dir, "package.json"), "utf8")).not.toContain("tsdown");
			}
			const crustDevDependencies = jsonObject(
				readJsonObject(join(repoRoot, "packages/crust/package.json")),
				"devDependencies",
			);
			const backend = {
				tsdown: jsonString(crustDevDependencies, "tsdown"),
				"@tsdown/exe": jsonString(crustDevDependencies, "@tsdown/exe"),
			};
			expect(stagedRoot).not.toHaveProperty("dependencies");
			const host = stagedPackages.find((pkg) => pkg.target === target);
			if (!host) {
				throw new Error(`Build crust for ${target} before running this test.`);
			}
			const hostName = jsonString(host, "name");
			const specs: Record<string, string> = {};
			const versions: Record<string, string> = {};
			// Read-only input: pack staged tools, never workspace source manifests.
			for (const dir of [
				join(repoRoot, "packages/create-crust/.crust/root"),
				join(stage, "root"),
				join(stage, jsonString(host, "dir")),
			]) {
				const pkg = readJsonObject(join(dir, "package.json"));
				const result = await run(
					["npm", "pack", dir, "--ignore-scripts", "--json", "--pack-destination", packs],
					consumer,
					0,
					60_000,
				);
				const packedName = jsonString(pkg, "name");
				const [packed] = jsonArray(parseJsonText(result.stdout));
				specs[packedName] = pathToFileURL(join(packs, jsonString(packed, "filename"))).href;
				versions[packedName] = jsonString(pkg, "version");
			}
			// The scaffolded project's runtime dependencies, packed from their local builds.
			const runtimePackages = workspaceClosure([
				"@crustjs/core",
				"@crustjs/extensions",
				"@crustjs/testing",
			]);
			for (const { name, dir } of runtimePackages) {
				if (!existsSync(join(dir, "dist"))) {
					throw new Error(`Build ${name} first.`);
				}
				const pkg = readJsonObject(join(dir, "package.json"));
				// pnpm rewrites workspace ranges; disabling lifecycle scripts avoids source-tree writes.
				const result = await run(
					["pnpm", "pack", "--ignore-scripts", "--json", "--pack-destination", packs],
					dir,
					0,
					60_000,
				);
				const packedName = jsonString(pkg, "name");
				specs[packedName] = pathToFileURL(
					jsonString(parseJsonText(result.stdout), "filename"),
				).href;
				versions[packedName] = jsonString(pkg, "version");
			}
			const packedSpec = (name: string) => defined(specs[name], `a packed tarball of ${name}`);
			async function install(dir: string) {
				await run(
					["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
					dir,
					0,
					120_000,
				);
			}
			function assertInstalled(dir: string, names: Array<string>) {
				const modules = realpathSync(join(dir, "node_modules"));
				const lock = readJsonObject(join(dir, "package-lock.json"));
				for (const name of names) {
					const installed = realpathSync(join(modules, name));
					expect(isWithin(modules, installed)).toBe(true);
					const pkg = readJsonObject(join(installed, "package.json"));
					expect(pkg.name).toBe(name);
					expect(pkg.version).toBe(versions[name]);
					const resolved = jsonString(lock, "packages", `node_modules/${name}`, "resolved");
					expect(resolved.startsWith("file:")).toBe(true);
					expect(realpathSync(resolve(dir, resolved.slice(5)))).toBe(
						realpathSync(fileURLToPath(packedSpec(name))),
					);
				}
			}
			writeFileSync(
				join(consumer, "package.json"),
				JSON.stringify({
					name: "tool-consumer",
					private: true,
					dependencies: { "create-crust": specs["create-crust"] },
				}),
			);
			await install(consumer);
			assertInstalled(consumer, ["create-crust"]);
			const create = shim(consumer, "create-crust", "create-crust");
			const scaffoldArgs = ["--runtime", "bun", "--no-install", "--no-git"];
			const templates = join(consumer, "node_modules/create-crust/templates");
			// Fixture-only red/green probe: source/staging templates must not rescue the installed bundle.
			renameSync(templates, `${templates}.hidden`);
			try {
				const red = await run(
					[create, join(consumer, "missing-templates"), ...scaffoldArgs],
					consumer,
					1,
				);
				expect(red.stderr).toContain("templates");
			} finally {
				renameSync(`${templates}.hidden`, templates);
			}
			const scaffold = await run([create, project, ...scaffoldArgs], consumer);
			expect(scaffold.stdout).toContain("Created installed-cli!");
			const pkg = readJsonObject(join(project, "package.json"));
			expect(jsonObject(pkg, "crust").runtime).toBe("bun");
			expect(pkg.bin).toEqual({ "installed-cli": "src/cli.ts" });
			expect(jsonObject(pkg, "scripts").build).toBe("crust build");
			const dependencies = jsonObject(pkg, "dependencies");
			const devDependencies = jsonObject(pkg, "devDependencies");
			for (const name of ["core", "extensions"]) {
				expect(dependencies[`@crustjs/${name}`]).toBe(`^${versions[`@crustjs/${name}`]}`);
			}
			expect(devDependencies["@crustjs/crust"]).toBe(`^${versions["@crustjs/crust"]}`);
			devDependencies["@crustjs/crust"] = packedSpec("@crustjs/crust");
			for (const { name } of runtimePackages) {
				(name in dependencies ? dependencies : devDependencies)[name] = packedSpec(name);
			}
			// Explicit unpublished host provision, not a test of registry optional-dependency selection.
			// Keep it optional/transitive so a direct platform bin cannot shadow the root shim.
			pkg.overrides = { [hostName]: packedSpec(hostName) };
			writeFileSync(join(project, "package.json"), `${JSON.stringify(pkg, null, "\t")}\n`);
			await install(project);
			assertInstalled(project, [
				...runtimePackages.map(({ name }) => name),
				"@crustjs/crust",
				hostName,
			]);
			expect(existsSync(join(project, "node_modules/@crustjs/crust/schema/package.json"))).toBe(
				true,
			);
			const crust = shim(project, "crust", "@crustjs/crust");
			const binary = join(project, "node_modules", hostName, jsonString(host, "bins", "crust"));
			await run([crust, "--help"], project);
			renameSync(binary, `${binary}.hidden`);
			try {
				const red = await run([crust, "--help"], project, 1);
				expect(red.stderr).toContain("Missing platform package");
			} finally {
				renameSync(`${binary}.hidden`, binary);
			}
			await run([crust, "--help"], project);
			expect(existsSync(join(project, ".crust"))).toBe(false);
			await run([crust, "build", "--target", bunTarget], project, 0, 120_000);
			const built = readJsonObject(join(project, ".crust/manifest.json"));
			expect(jsonObject(built, "root").bins).toEqual(["installed-cli"]);
			expect(built.packages).toHaveLength(1);
			expect(jsonObject(built, "packages", 0).target).toBe(target);
			expect(jsonObject(built, "build")["installed-cli"]).toBeDefined();
			expect(
				existsSync(
					join(
						project,
						".crust",
						jsonString(built, "packages", 0, "dir"),
						jsonString(built, "packages", 0, "bins", "installed-cli"),
					),
				),
			).toBe(true);
			const launcher = join(project, ".crust/root/bin/installed-cli.js");
			for (const [args, output] of [
				[[], "Hello, world!"],
				[["Ada", "--greet", "Ahoy"], "Ahoy, Ada!"],
			] as const) {
				const result = await run([launcher, ...args], project);
				expect(result.stdout.trim()).toBe(output);
				expect(result.stderr).toBe("");
			}
			const help = await run([launcher, "--help"], project);
			expect(help.stdout).toContain("installed-cli");
			const invalid = await run([launcher, "--not-a-real-flag"], project, 2);
			expect(invalid.stderr).toContain("--not-a-real-flag");

			// Without bun on PATH the installed crust compiles with its embedded Bun,
			// and binaries record that Bun's version.
			const nodeOnly = join(root, "node-only");
			mkdirSync(nodeOnly);
			symlinkSync(realpathSync(defined(which("node"), "node on PATH")), join(nodeOnly, "node"));
			const bunVersion = (await run(["bun", "--version"], consumer)).stdout.trim();
			const embedded = await run(
				[crust, "build", "--target", bunTarget],
				project,
				0,
				120_000,
				nodeOnly,
			);
			expect(embedded.stdout).toContain(`✓ Compiler     bun ${bunVersion} (${binary})`);
			expect(readJsonObject(join(project, ".crust/manifest.json"))).toMatchObject({
				runtime: "bun",
				artifact: "binary",
				embeddedRuntimeVersion: bunVersion,
			});

			// --artifact overrides the template's crust.artifact: a Bun runtime package
			// whose command runs on the consumer's bun, bundled by the embedded Bun.
			const runtimePackage = await run(
				[crust, "build", "--artifact", "package"],
				project,
				0,
				120_000,
				nodeOnly,
			);
			expect(runtimePackage.stdout).toContain("· bun package");
			const packaged = readJsonObject(join(project, ".crust/manifest.json"));
			expect(packaged).toMatchObject({ runtime: "bun", artifact: "package", packages: [] });
			expect(packaged).not.toHaveProperty("embeddedRuntimeVersion");
			expect(readFileSync(launcher, "utf8").startsWith("#!/usr/bin/env bun\n")).toBe(true);
			const underBun = await run([launcher, "Ada"], project);
			expect(underBun.stdout.trim()).toBe("Hello, Ada!");
			await run([launcher, "Ada"], project, 127, 30_000, nodeOnly);

			// Node standalone binaries: the installed crust runs the project's own tsdown
			// under the Node on PATH, here the only tool besides tar and xz (which unpack
			// the cached Node download); no global tsdown or NODE_PATH.
			const seaNode = join(root, "sea-node");
			mkdirSync(seaNode);
			symlinkSync(realpathSync(join(seaNodeDir, "node")), join(seaNode, "node"));
			const seaPath = [
				seaNode,
				...new Set(
					["tar", "xz"].map((tool) =>
						dirname(realpathSync(defined(which(tool), `${tool} on PATH`))),
					),
				),
			].join(delimiter);
			const seaVersion = (await run(["node", "--version"], consumer, 0, 30_000, seaPath)).stdout
				.trim()
				.replace(/^v/, "");
			pkg.crust = { ...jsonObject(pkg, "crust"), runtime: "node", artifact: "binary" };
			Object.assign(jsonObject(pkg, "devDependencies"), backend);
			writeFileSync(join(project, "package.json"), `${JSON.stringify(pkg, null, "\t")}\n`);
			await install(project);
			// Fixture-only red/green probe: without the project's tsdown the build says what to
			// install before it replaces the stage.
			const tsdown = join(project, "node_modules/tsdown");
			writeFileSync(join(project, ".crust/kept.txt"), "kept\n");
			renameSync(tsdown, `${tsdown}.hidden`);
			try {
				const red = await run([crust, "build", "--target", target], project, 1, 60_000, seaPath);
				expect(red.stderr).toContain(
					"tsdown, which builds node standalone binaries, is not installed in",
				);
				expect(red.stderr).toContain(
					`Install both as devDependencies: tsdown@${backend.tsdown} @tsdown/exe@${backend["@tsdown/exe"]}.`,
				);
			} finally {
				renameSync(`${tsdown}.hidden`, tsdown);
			}
			expect(readFileSync(join(project, ".crust/kept.txt"), "utf8")).toBe("kept\n");
			const nodeBinary = await run(
				[crust, "build", "--target", target],
				project,
				0,
				180_000,
				seaPath,
			);
			expect(nodeBinary.stdout).toContain(
				`✓ Compiler     node ${seaVersion} (${join(seaNode, "node")})`,
			);
			const nodeManifest = readJsonObject(join(project, ".crust/manifest.json"));
			expect(nodeManifest).toMatchObject({
				runtime: "node",
				artifact: "binary",
				embeddedRuntimeVersion: seaVersion,
				packages: [{ target, bins: { "installed-cli": `bin/installed-cli-${target}` } }],
			});
			expect(jsonObject(nodeManifest, "build")["installed-cli"]).toBeDefined();
			const nodeExecutable = join(project, ".crust", target, `bin/installed-cli-${target}`);
			const emptyPath = join(root, "empty-path");
			mkdirSync(emptyPath);
			const standalone = await run([nodeExecutable, "Ada"], root, 0, 30_000, emptyPath);
			expect(standalone.stdout.trim()).toBe("Hello, Ada!");

			// The installed crust, and the launcher it builds, run on the oldest supported Node.
			const legacy = join(root, "legacy-node");
			mkdirSync(legacy);
			symlinkSync(realpathSync(legacyNode), join(legacy, "node"));
			const legacyPath = [legacy, env.PATH].join(delimiter);
			pkg.crust = { ...jsonObject(pkg, "crust"), runtime: "bun", artifact: "binary" };
			writeFileSync(join(project, "package.json"), `${JSON.stringify(pkg, null, "\t")}\n`);
			await run(["node", "--version"], project, 0, 30_000, legacyPath);
			await run([crust, "build", "--target", bunTarget], project, 0, 120_000, legacyPath);
			expect(readJsonObject(join(project, ".crust/manifest.json"))).toMatchObject({
				runtime: "bun",
				artifact: "binary",
			});
			const legacyRun = await run([launcher, "Ada"], project, 0, 30_000, legacyPath);
			expect(legacyRun.stdout.trim()).toBe("Hello, Ada!");
			passed = true;
		} finally {
			if (passed) {
				rmSync(root, { recursive: true, force: true });
			} else {
				for (const [label, dir] of [
					["consumer", consumer],
					["project", project],
				] as const) {
					for (const file of ["package.json", "package-lock.json", ".crust/manifest.json"]) {
						if (existsSync(join(dir, file))) {
							copyFileSync(
								join(dir, file),
								join(diagnostics, `${label}-${file.replaceAll("/", "-")}`),
							);
						}
					}
				}
				process.stderr.write(
					`Installed-tool smoke failed; fixture and command logs retained at ${root}\n`,
				);
			}
		}
	}, 300_000);
});
