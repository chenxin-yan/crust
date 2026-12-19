import { execFileSync, spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import type { PathLike } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { run as runApp, Crust } from "crustjs";
import { captureExecute } from "crustjs/testing";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";

const corePath = fileURLToPath(import.meta.resolve("crustjs"));

import schema from "../schema/package.json";
import {
	defined,
	linkNodeExeBackend,
	packageVersion,
	readJsonObject,
	requireTool,
} from "../tests/helpers.ts";
import { ARTIFACT_KINDS } from "./artifact-kinds.ts";
import { formatSize } from "./build-output.ts";
import {
	build as buildProject,
	CRUST_CONFIG_KEYS,
	planBuild,
	readCrustConfig,
	resolveBinEntries,
} from "./build.ts";
import type { BuildOptions } from "./build.ts";
import { DEFINE_ENV_KEY } from "./bundle.ts";
import { buildCommand } from "./commands/build.ts";
import { BUILD_RUNTIMES, BUN_TARGETS, hostTarget, NODE_TARGETS } from "./targets.ts";

const host = hostTarget(BUN_TARGETS);

// Sources whose renameSync fails, to exercise how build() swaps in the new .crust/.
const failRenameFrom = vi.hoisted(() => new Set<string>());
vi.mock("node:fs", async (importOriginal) => {
	const fs = await importOriginal<typeof import("node:fs")>();
	return {
		...fs,
		renameSync: (from: PathLike, to: PathLike) => {
			if (failRenameFrom.has(String(from))) {
				throw Object.assign(
					new Error(`EXDEV: cross-device link not permitted, rename '${String(from)}'`),
					{
						code: "EXDEV",
					},
				);
			}
			fs.renameSync(from, to);
		},
	};
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("planBuild", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-build-plan-"));
	const baseFlags: BuildOptions = {};
	const binary: BuildOptions = { artifact: "binary" };
	const runtimePackage: BuildOptions = { artifact: "package" };
	// Every plan needs a package name: without an object bin it names the command.
	const writePackageJson = (pkg: Record<string, JsonValue>) =>
		writeFileSync(
			join(tmpDir, "package.json"),
			JSON.stringify({ name: "plan-cli", version: "1.0.0", ...pkg }),
		);

	beforeAll(() => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		writeFileSync(join(tmpDir, "src", "cli.ts"), "export {};\n");
		writeFileSync(join(tmpDir, ".env"), "PUBLIC_TEST=1\n");
	});

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));
	beforeEach(() => writePackageJson({}));
	afterEach(() => rmSync(join(tmpDir, "package.json"), { force: true }));

	it("defaults to Bun and src/cli.ts without project configuration", () => {
		expect(planBuild(binary, tmpDir)).toMatchObject({
			runtime: "bun",
			runtimeSource: "default",
			artifact: "binary",
			entries: [{ command: "plan-cli", entryPath: join(tmpDir, "src", "cli.ts") }],
		});
	});

	it("requires an explicit artifact kind", () => {
		expect(() => planBuild(baseFlags, tmpDir)).toThrow(
			'crust build needs an artifact kind: pass --artifact package|binary or set package.json "crust": { "artifact": "package" | "binary" }.',
		);
		// Checked before bin entries.
		writePackageJson({ bin: { cli: "src/missing.ts" } });
		expect(() => planBuild(baseFlags, tmpDir)).toThrow("crust build needs an artifact kind");
		// Programmatic callers are validated like the CLI's choices.
		// @ts-expect-error an invalid artifact from an untyped caller
		expect(() => planBuild({ artifact: "exe" }, tmpDir)).toThrow(
			'Invalid artifact "exe". Valid artifacts: package, binary',
		);
	});

	it("takes the artifact option over package.json crust.artifact and keeps runtime inference", () => {
		writePackageJson({ crust: { artifact: "package" } });
		expect(planBuild(baseFlags, tmpDir)).toMatchObject({
			runtime: "bun",
			runtimeSource: "default",
			artifact: "package",
		});
		expect(planBuild(binary, tmpDir)).toMatchObject({ runtime: "bun", artifact: "binary" });
		writePackageJson({ crust: { artifact: "binary" } });
		expect(planBuild(runtimePackage, tmpDir)).toMatchObject({ artifact: "package" });
		expect(planBuild(runtimePackage, tmpDir)).not.toHaveProperty("targets");
		// The artifact never selects the runtime: node inference still applies.
		writePackageJson({ devDependencies: { "@types/node": "^22" }, crust: { artifact: "package" } });
		expect(planBuild(baseFlags, tmpDir)).toMatchObject({
			runtime: "node",
			runtimeSource: "inferred from @types/node",
			artifact: "package",
		});
	});

	it("uses AOT instead of implicit bytecode and lets flags override package defaults", () => {
		const trim = { allow: ["color"], remove: ["sqlite"], locales: ["en"], log: true };
		writePackageJson({ crust: { artifact: "binary", aot: true, trim } });
		expect(planBuild({}, tmpDir)).toMatchObject({ aot: true, bytecode: false, trim });
		expect(planBuild({ aot: false, trim: false }, tmpDir)).toMatchObject({
			aot: false,
			bytecode: true,
			trim: false,
		});
		expect(() => planBuild({ bytecode: true }, tmpDir)).toThrow(/--aot.*--bytecode/);
		expect(() => planBuild({ targets: ["bun-linux-x64", "bun-darwin-arm64"] }, tmpDir)).toThrow(
			/host/,
		);
	});

	it("accepts trim without AOT but rejects both outside Bun binaries", () => {
		expect(planBuild({ ...binary, trim: true }, tmpDir)).toMatchObject({
			bytecode: true,
			trim: true,
		});
		for (const option of [{ aot: true }, { trim: true }]) {
			writePackageJson({});
			expect(() => planBuild({ ...runtimePackage, ...option }, tmpDir)).toThrow(/Bun binaries/);
			writePackageJson({ crust: { runtime: "node" } });
			expect(() => planBuild({ ...binary, ...option }, tmpDir)).toThrow(/Bun binaries/);
		}
	});

	it("rejects malformed compiler options before invoking Bun", () => {
		expect(() => readCrustConfig({ crust: { aot: 1 } })).toThrow(/crust.aot/);
		for (const trim of [null, "true", [], { locales: [1] }, { log: "yes" }, { typo: [] }]) {
			expect(() => readCrustConfig({ crust: { trim } })).toThrow(/crust.trim/);
		}
	});

	it("precompiles bytecode by default only for bun binaries, and for bun packages on request", () => {
		writePackageJson({ crust: { runtime: "bun", artifact: "binary" } });
		expect(planBuild(baseFlags, tmpDir)).toMatchObject({ bytecode: true });
		expect(planBuild({ bytecode: false }, tmpDir)).toMatchObject({ bytecode: false });
		for (const crust of [
			{ runtime: "bun", artifact: "package" },
			{ runtime: "node", artifact: "binary" },
			{ runtime: "node", artifact: "package" },
		]) {
			writePackageJson({ crust });
			expect(planBuild(baseFlags, tmpDir)).toMatchObject({ bytecode: false });
		}
		writePackageJson({ crust: { runtime: "bun", artifact: "package" } });
		expect(planBuild({ bytecode: true }, tmpDir)).toMatchObject({ bytecode: true });
	});

	it("plans a Node code cache unless crust.codeCache is false", () => {
		writePackageJson({ crust: { runtime: "node", artifact: "package" } });
		expect(planBuild(baseFlags, tmpDir)).toMatchObject({ codeCache: true });
		writePackageJson({ crust: { runtime: "node", artifact: "package", codeCache: false } });
		expect(planBuild(baseFlags, tmpDir)).toMatchObject({ codeCache: false });
	});

	it("plans node standalone binaries over Node's own target table", () => {
		writePackageJson({
			crust: { runtime: "node", artifact: "binary", targets: [...NODE_TARGETS.targets] },
		});
		expect(planBuild(baseFlags, tmpDir)).toMatchObject({
			runtime: "node",
			artifact: "binary",
			targets: [...NODE_TARGETS.targets],
		});
		// Inferred node runtime, --artifact binary, explicit targets deduplicated in order.
		writePackageJson({ devDependencies: { "@types/node": "^22" } });
		expect(
			planBuild({ ...binary, targets: ["win-x64", "linux-arm64", "win-x64"] }, tmpDir),
		).toMatchObject({
			runtime: "node",
			runtimeSource: "inferred from @types/node",
			targets: ["win-x64", "linux-arm64"],
		});
		// tsdown has no Bun plugin support; the same plugins still work for a Node runtime package.
		writePackageJson({ crust: { runtime: "node", bunPlugins: ["./plugin.ts"] } });
		expect(() => planBuild(binary, tmpDir)).toThrow(
			"package.json crust.bunPlugins is not supported for node standalone binaries.",
		);
		expect(planBuild(runtimePackage, tmpDir)).toMatchObject({
			runtime: "node",
			artifact: "package",
			bunPlugins: ["./plugin.ts"],
		});
	});

	it.skipIf(host === null || hostTarget(NODE_TARGETS) === null)(
		"stages only this machine's target without --target or crust.targets",
		() => {
			expect(planBuild(binary, tmpDir)).toMatchObject({ runtime: "bun", targets: [host] });
			writePackageJson({ crust: { runtime: "node", artifact: "binary" } });
			expect(planBuild(baseFlags, tmpDir)).toMatchObject({
				runtime: "node",
				targets: [hostTarget(NODE_TARGETS)],
			});
		},
	);

	it.skipIf(host === null || hostTarget(NODE_TARGETS) === null)(
		"resolves the host override per runtime without changing the release targets",
		() => {
			writePackageJson({
				crust: { runtime: "bun", artifact: "binary", aot: true, targets: [...BUN_TARGETS.targets] },
			});
			expect(planBuild({ targets: ["host"] }, tmpDir)).toMatchObject({ targets: [host] });
			expect(() => planBuild({}, tmpDir)).toThrow(/--aot only supports the host/);
			writePackageJson({
				crust: { runtime: "node", artifact: "binary", targets: [...NODE_TARGETS.targets] },
			});
			expect(planBuild({ targets: ["host"] }, tmpDir)).toMatchObject({
				targets: [hostTarget(NODE_TARGETS)],
			});
			expect(planBuild({}, tmpDir)).toMatchObject({ targets: [...NODE_TARGETS.targets] });
		},
	);

	it("reserves host for a single build override, never a release target", () => {
		writePackageJson({ crust: { artifact: "binary", targets: ["host"] } });
		expect(() => planBuild({}, tmpDir)).toThrow('Unknown target "host"');
		expect(() => planBuild({ targets: ["host", "bun-linux-x64"] }, tmpDir)).toThrow(
			/--target host.*alone/,
		);
		expect(() => planBuild({ ...runtimePackage, targets: ["host"] }, tmpDir)).toThrow(
			/--target cannot be used/,
		);
	});

	it("stages package.json crust.targets unless --target is passed", () => {
		writePackageJson({ crust: { targets: ["bun-linux-x64", "bun-darwin-arm64"] } });
		expect(planBuild(binary, tmpDir)).toMatchObject({
			runtime: "bun",
			targets: ["bun-linux-x64", "bun-darwin-arm64"],
		});
		expect(planBuild({ ...binary, targets: ["bun-linux-arm64"] }, tmpDir)).toMatchObject({
			targets: ["bun-linux-arm64"],
		});
		writePackageJson({ crust: { targets: ["linux-x64"] } });
		expect(() => planBuild(binary, tmpDir)).toThrow(
			'Unknown target "linux-x64". Targets must use canonical Bun names. Did you mean "bun-linux-x64"?',
		);
		for (const runtime of ["node", "bun"]) {
			writePackageJson({ crust: { runtime, artifact: "package", targets: ["bun-linux-x64"] } });
			expect(() => planBuild(baseFlags, tmpDir)).toThrow(
				"package.json crust.targets is not supported for runtime packages (artifact package)",
			);
		}
		// --artifact package overriding crust.artifact binary ignores the binaries' targets.
		writePackageJson({ crust: { artifact: "binary", targets: ["bun-linux-x64"] } });
		expect(planBuild(runtimePackage, tmpDir)).toMatchObject({ artifact: "package" });
		expect(planBuild(runtimePackage, tmpDir)).not.toHaveProperty("targets");
	});

	it("infers the runtime from @types/node, never from lockfiles", () => {
		const nodeTypes = { devDependencies: { "@types/node": "^22" } };
		writePackageJson(nodeTypes);
		expect(planBuild(runtimePackage, tmpDir)).toMatchObject({
			runtime: "node",
			runtimeSource: "inferred from @types/node",
		});
		writePackageJson({ dependencies: { "@types/node": "^22" } });
		expect(planBuild(runtimePackage, tmpDir).runtime).toBe("node");
		writePackageJson({ devDependencies: { "@types/node": "^22", "@types/bun": "^1" } });
		expect(planBuild(runtimePackage, tmpDir)).toMatchObject({
			runtime: "bun",
			runtimeSource: "default",
		});

		writeFileSync(join(tmpDir, "bun.lock"), "");
		try {
			// The lockfile is not a signal.
			writePackageJson(nodeTypes);
			expect(planBuild(binary, tmpDir)).toMatchObject({
				runtime: "node",
				runtimeSource: "inferred from @types/node",
			});
			// Explicit configuration beats inference.
			writePackageJson({ ...nodeTypes, crust: { runtime: "bun" } });
			expect(planBuild(binary, tmpDir)).toMatchObject({
				runtime: "bun",
				runtimeSource: "from package.json",
			});
		} finally {
			rmSync(join(tmpDir, "bun.lock"));
		}
	});

	it.each(["python"])("rejects the invalid configured runtime %j", (runtime) => {
		writePackageJson({ crust: { runtime } });
		expect(() => planBuild(baseFlags, tmpDir)).toThrow(
			`Invalid package.json crust.runtime "${runtime}". Valid runtimes: bun, node`,
		);
	});

	it("builds every bin entry under its command name, in declaration order", () => {
		writeFileSync(join(tmpDir, "src", "admin.ts"), "export {};\n");
		writePackageJson({
			name: "@scope/tool",
			bin: { greet: "./src/cli.ts", "admin-tool": "src/admin.ts" },
		});
		expect(planBuild(binary, tmpDir).entries).toEqual([
			{ command: "greet", entryPath: join(tmpDir, "src", "cli.ts") },
			{ command: "admin-tool", entryPath: join(tmpDir, "src", "admin.ts") },
		]);
		// A string bin is the entry of a command named after the unscoped package name.
		writePackageJson({ name: "@scope/tool", bin: "src/admin.ts" });
		expect(planBuild(binary, tmpDir).entries).toEqual([
			{ command: "tool", entryPath: join(tmpDir, "src", "admin.ts") },
		]);
	});

	it("rejects a missing, unparsable, or non-object package.json before reading any field", () => {
		writeFileSync(join(tmpDir, "package.json"), "not json");
		expect(() => planBuild(baseFlags, tmpDir)).toThrow(`Failed to parse package.json in ${tmpDir}`);
		rmSync(join(tmpDir, "package.json"));
		expect(() => planBuild(binary, tmpDir)).toThrow(
			`package.json not found in ${tmpDir}\n  crust build requires a package.json with name and version fields.`,
		);
		writeFileSync(join(tmpDir, "package.json"), "[]");
		expect(() => planBuild(binary, tmpDir)).toThrow(
			`package.json in ${tmpDir} must contain a JSON object.`,
		);
	});

	it("reads only the fields it uses, whatever else package.json holds", () => {
		const depth = 100_000;
		writeFileSync(
			join(tmpDir, "package.json"),
			`{"name": "plan-cli", "version": "1.0.0", "huge": 1e999, "deep": ${"[".repeat(depth)}${"]".repeat(depth)}}`,
		);
		expect(planBuild(binary, tmpDir)).toMatchObject({ artifact: "binary" });
	});

	const rejectedCases: Array<{
		name: string;
		crust: JsonValue;
		flags: Partial<BuildOptions>;
		error: string;
	}> = [
		{
			name: "Node packages with targets",
			crust: { runtime: "node", artifact: "package" },
			flags: { targets: ["bun-linux-x64"] },
			error: "--target cannot be used with runtime packages (artifact package)",
		},
		{
			name: "bytecode for Node packages",
			crust: { runtime: "node", artifact: "package" },
			flags: { bytecode: true },
			error: "--bytecode is not supported with the node runtime",
		},
		{
			name: "bytecode for Node binaries",
			crust: { runtime: "node", artifact: "binary" },
			flags: { bytecode: true },
			error: "--bytecode is not supported with the node runtime",
		},
	];
	for (const testCase of rejectedCases) {
		it(`rejects ${testCase.name}`, () => {
			writePackageJson({ crust: testCase.crust });
			expect(() => planBuild({ ...baseFlags, ...testCase.flags }, tmpDir)).toThrow(testCase.error);
		});
	}

	it("keeps crust.external names in order for Node and Bun runtime packages and defaults to none", () => {
		expect(planBuild(runtimePackage, tmpDir).external).toEqual([]);
		const dependencies = { "better-sqlite3": "^12.0.0", typescript: "7.0.2", unused: "^1.0.0" };
		for (const runtime of ["node", "bun"]) {
			writePackageJson({
				dependencies,
				crust: { runtime, external: ["typescript", "better-sqlite3"] },
			});
			expect(planBuild(runtimePackage, tmpDir)).toMatchObject({
				runtime,
				external: ["typescript", "better-sqlite3"],
			});
		}
		// An empty list is a no-op for every runtime and artifact.
		for (const runtime of ["bun", "node"]) {
			writePackageJson({ crust: { runtime, external: [] } });
			expect(planBuild(binary, tmpDir).external).toEqual([]);
			expect(planBuild(runtimePackage, tmpDir).external).toEqual([]);
		}
	});

	it.each(["user/repo.tgz", "npm/cli#releases/v1.tgz", "npm:crustjs-plugin@latest"])(
		"accepts publishable range %s in crust.external",
		(range) => {
			writePackageJson({
				dependencies: { hosted: range },
				crust: { runtime: "node", external: ["hosted"] },
			});
			expect(planBuild(runtimePackage, tmpDir).external).toEqual(["hosted"]);
		},
	);

	type ExternalRejectedCase = {
		name: string;
		pkg: Record<string, JsonValue>;
		flags?: BuildOptions;
		error: string;
	};
	it("ignores crust.external for binaries chosen by the artifact option", () => {
		const dependencies = { "fake-native": "^1.0.0" };
		const crusts: Array<JsonValue> = [
			{ runtime: "node", artifact: "package", external: ["fake-native"] },
			{ runtime: "node", external: ["fake-native"] },
		];
		for (const crust of crusts) {
			writePackageJson({ dependencies, crust });
			expect(planBuild({ ...binary, targets: ["linux-x64"] }, tmpDir).external).toEqual([]);
		}
	});

	const externalRejectedCases: Array<ExternalRejectedCase> = [
		{
			name: "crust.artifact binary",
			pkg: {
				dependencies: { "fake-native": "^1.0.0" },
				crust: { runtime: "node", artifact: "binary", external: ["fake-native"] },
			},
			error:
				"package.json crust.external is not supported for standalone binaries (artifact binary)",
		},
		...["crustjs", "@crustjs/utils"].map((name): ExternalRejectedCase => ({
			name,
			pkg: {
				dependencies: { [name]: "^0.5.0" },
				crust: { runtime: "node", artifact: "package", external: [name] },
			},
			error: `package.json crust.external cannot name ${JSON.stringify(name)}`,
		})),
		...[
			{ range: "npm:crustjs", target: "crustjs" },
			{ range: "NPM:crustjs@^0.9.0", target: "crustjs" },
			{ range: "npm:@crustjs/utils@0.2.2", target: "@crustjs/utils" },
		].map(({ range, target }): ExternalRejectedCase => ({
			name: `an npm alias (${range})`,
			pkg: {
				dependencies: { alias: range },
				crust: { runtime: "node", artifact: "package", external: ["alias"] },
			},
			error: `package.json crust.external cannot name "alias" (an alias of ${target})`,
		})),
		{
			name: "a name in several non-dependencies sections",
			pkg: {
				devDependencies: { "fake-native": "^1.0.0" },
				peerDependencies: { "fake-native": "^1.0.0" },
				crust: { runtime: "bun", artifact: "package", external: ["fake-native"] },
			},
			error:
				'package.json crust.external entry "fake-native" is in devDependencies and peerDependencies, not dependencies.',
		},
		// Requiring a dependencies key also rejects subpaths and wildcards.
		...["missing", "fake-native/sub", "fake-*"].map((name): ExternalRejectedCase => ({
			name: `a name missing from dependencies (${name})`,
			pkg: {
				dependencies: { "fake-native": "^1.0.0" },
				crust: { runtime: "node", artifact: "package", external: ["fake-native", name] },
			},
			error: `package.json crust.external entry ${JSON.stringify(name)} is not in package.json dependencies.`,
		})),
		...[
			"workspace:^",
			"file:../native",
			"../native",
			"/opt/native",
			"~/native",
			String.raw`C:\native`,
			"native.tgz",
			"vendor/packages/native.tgz",
			String.raw`vendor\native.tgz`,
			1,
		].map((range): ExternalRejectedCase => ({
			name: `the dependency range ${JSON.stringify(range)}`,
			pkg: {
				dependencies: { "fake-native": range },
				crust: { runtime: "node", artifact: "package", external: ["fake-native"] },
			},
			error: `package.json dependencies["fake-native"] must be a publishable range, not ${JSON.stringify(range)}.`,
		})),
	];
	for (const testCase of externalRejectedCases) {
		it(`rejects crust.external for ${testCase.name}`, () => {
			writePackageJson(testCase.pkg);
			expect(() => planBuild({ ...baseFlags, ...testCase.flags }, tmpDir)).toThrow(testCase.error);
		});
	}

	it("merges the define option over crust.define per key, as JSON literals", () => {
		expect(planBuild(binary, tmpDir).define).toEqual({});
		writePackageJson({
			crust: {
				define: {
					"process.env.APP_RELEASE": "dev",
					"process.env.APP_CHANNEL": "stable",
					"import.meta.env.COUNT": 3,
					"process.env.CONFIG.retries": 2,
					__DEBUG__: false,
					$none: null,
				},
			},
		});
		expect(
			planBuild(
				{ ...binary, define: { "process.env.APP_RELEASE": '1.2.3 "rc"', ünï: "1" } },
				tmpDir,
			).define,
		).toEqual({
			"process.env.APP_RELEASE": String.raw`"1.2.3 \"rc\""`,
			"process.env.APP_CHANNEL": '"stable"',
			"import.meta.env.COUNT": "3",
			"process.env.CONFIG.retries": "2",
			__DEBUG__: "false",
			$none: "null",
			ünï: '"1"',
		});
	});

	it("rejects define keys Bun would ignore or that crust and PUBLIC_* inlining own", () => {
		for (const key of ["", "my key", "process.env.A-B", "a=b", "1a", "process..env", "a."]) {
			const error = `Invalid define key ${JSON.stringify(key)}.\n  A key is the expression to replace: an identifier or a dotted path, such as process.env.APP_RELEASE.`;
			expect(() => planBuild({ ...binary, define: { [key]: "x" } }, tmpDir)).toThrow(error);
			writePackageJson({ crust: { define: { [key]: "x" } } });
			expect(() => planBuild(binary, tmpDir)).toThrow(error);
			writePackageJson({});
		}
		for (const value of [3, true, null]) {
			expect(() =>
				planBuild({ ...binary, define: { "process.env.APP_RETRIES": value } }, tmpDir),
			).toThrow(
				'Invalid define value for "process.env.APP_RETRIES": a process.env constant is a string, as a variable is.',
			);
		}
		expect(() =>
			planBuild({ ...binary, define: { "process.env.APP_RELEASE": "1.0\0bad" } }, tmpDir),
		).toThrow(
			'Invalid define value for "process.env.APP_RELEASE": a process.env constant cannot contain a null byte.',
		);
		for (const key of ["process", "process.env", "__proto__"]) {
			expect(() => planBuild({ ...binary, define: { [key]: "x" } }, tmpDir)).toThrow(
				`define key "${key}" is reserved.\n  Define a path below process.env, such as process.env.APP_RELEASE.`,
			);
		}
		expect(() =>
			planBuild({ ...binary, define: { "process.env.__proto__": "x" } }, tmpDir),
		).toThrow(
			'define key "process.env.__proto__" is reserved: crust build cannot set a variable named __proto__.',
		);
		for (const key of [
			"__CRUST_BUILT__",
			"__CRUST_ENTRY__",
			"process.env.CRUST_INTERNAL_SNAPSHOT_PATH",
		]) {
			expect(() => planBuild({ ...binary, define: { [key]: "0" } }, tmpDir)).toThrow(
				`define key "${key}" is reserved: crust build sets __CRUST_BUILT__, __CRUST_ENTRY__ and process.env.CRUST_INTERNAL_* itself.`,
			);
		}
		expect(() =>
			planBuild({ ...binary, define: { "process.env.PUBLIC_RELEASE": "1.2.3" } }, tmpDir),
		).toThrow(
			'define key "process.env.PUBLIC_RELEASE" names a PUBLIC_* variable, which bundles embed from the build environment and env files ahead of a define.\n  Set PUBLIC_RELEASE for the build instead, or define a name without the PUBLIC_ prefix.',
		);
		for (const value of [undefined, Number.NaN, ["1"], { a: 1 }]) {
			expect(() =>
				// @ts-expect-error constants are JSON scalars
				planBuild({ ...binary, define: { "process.env.APP_RELEASE": value } }, tmpDir),
			).toThrow(
				'Invalid define value for "process.env.APP_RELEASE": a constant is a string, finite number, boolean, or null.',
			);
		}
	});
});

describe("resolveBinEntries", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-bin-entries-"));
	const entries = (pkg: JsonObject) => resolveBinEntries(tmpDir, pkg);

	beforeAll(() => {
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		writeFileSync(join(tmpDir, "src", "cli.ts"), "export {};\n");
		writeFileSync(join(tmpDir, "src", "admin.ts"), "export {};\n");
	});
	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	it("requires a package name when bin is absent or a string", () => {
		const nameless: Array<JsonObject> = [{}, { name: "" }, { name: 1 }, { bin: "src/cli.ts" }];
		for (const pkg of nameless) {
			expect(() => entries(pkg)).toThrow("package.json is missing a name field");
		}
		expect(entries({ name: "@scope/my-cli" })).toEqual([
			{ command: "my-cli", entryPath: join(tmpDir, "src", "cli.ts") },
		]);
	});

	it("rejects malformed bin fields instead of guessing", () => {
		for (const bin of [{}, [], 1, null, ["src/cli.ts"]]) {
			expect(() => entries({ name: "x", bin })).toThrow(
				"package.json bin must be a source entry path or a non-empty object",
			);
		}
		expect(() => entries({ name: "x", bin: { cli: 1 } })).toThrow(
			'package.json bin "cli" must be a project-relative source entry path',
		);
	});

	it("rejects command names that could escape bin/ or break generated launchers", () => {
		for (const key of [
			"",
			".",
			"..",
			"-x",
			".hidden",
			"a/b",
			String.raw`a\b`,
			"a b",
			'a"b',
			"a$b",
			"café",
			"my~cli",
			"_tool",
		]) {
			expect(() => entries({ name: "x", bin: { [key]: "src/cli.ts" } })).toThrow(
				`package.json bin key ${JSON.stringify(key)} is not a valid command name`,
			);
		}
		for (const key of ["my-cli", "my.cli", "my_cli", "cli2", "MyCli2", "1up"]) {
			expect(entries({ name: "x", bin: { [key]: "src/cli.ts" } })[0]?.command).toBe(key);
		}
	});

	it("keeps every entry inside the project and requires it to exist", () => {
		for (const source of ["../cli.ts", join(tmpDir, "src", "cli.ts"), ".", "src/..", ""]) {
			expect(() => entries({ name: "x", bin: { cli: source } })).toThrow(
				`package.json bin "cli" entry ${JSON.stringify(source)} must be a file inside the project root`,
			);
		}
		expect(() => entries({ name: "x", bin: { cli: "src/missing.ts" } })).toThrow(
			`Entry file not found: ${join(tmpDir, "src", "missing.ts")}\n  Point package.json bin "cli"`,
		);
		expect(() => entries({ name: "x", bin: "src/missing.ts" })).toThrow(
			'Point package.json bin "x" at your CLI source entry',
		);
	});

	it("rejects two commands that build the same entry, however it is spelled", () => {
		const cli = realpathSync(join(tmpDir, "src", "cli.ts"));
		for (const alias of ["src/cli.ts", "./src/cli.ts", "src/../src/cli.ts", "src//cli.ts"]) {
			expect(() => entries({ name: "x", bin: { one: "src/cli.ts", two: alias } })).toThrow(
				`package.json bin "one" and "two" both build ${cli}`,
			);
		}
		// Symlinked spellings collide too, whether the link is the file or a directory above it.
		symlinkSync(join(tmpDir, "src", "cli.ts"), join(tmpDir, "src", "cli-link.ts"), "file");
		symlinkSync(join(tmpDir, "src"), join(tmpDir, "source"), "dir");
		for (const alias of ["src/cli-link.ts", "source/cli.ts"]) {
			expect(() => entries({ name: "x", bin: { one: "src/cli.ts", two: alias } })).toThrow(
				`package.json bin "one" and "two" both build ${cli}`,
			);
		}
		// The plan keeps the spelling the user wrote; only the collision check uses the real path.
		expect(entries({ name: "x", bin: { two: "source/cli.ts" } })).toEqual([
			{ command: "two", entryPath: join(tmpDir, "source", "cli.ts") },
		]);
		expect(entries({ name: "x", bin: { one: "src/cli.ts", two: "src/admin.ts" } })).toHaveLength(2);
	});

	it("rejects an entry in .crust/, which a successful build replaces", () => {
		const staged = join(tmpDir, ".crust", "source", "tool.ts");
		mkdirSync(dirname(staged), { recursive: true });
		writeFileSync(staged, "export {};\n");
		symlinkSync(join(tmpDir, ".crust", "source"), join(tmpDir, "staged-link"), "dir");
		// The source survives the swap, but the link it is reached through does not.
		symlinkSync(join("..", "src", "cli.ts"), join(tmpDir, ".crust", "relay.ts"), "file");
		symlinkSync(join(".crust", "relay.ts"), join(tmpDir, "relayed.ts"), "file");
		// On a case-insensitive volume, another spelling of the same directory.
		const sources = [".crust/source/tool.ts", "staged-link/tool.ts", "relayed.ts"];
		if (existsSync(join(tmpDir, ".CRUST"))) {
			sources.push(".CRUST/source/tool.ts");
		}
		try {
			for (const source of sources) {
				expect(() => entries({ name: "x", bin: { cli: source } })).toThrow(
					`package.json bin "cli" entry ${JSON.stringify(source)} is in or reached through the build output ${join(tmpDir, ".crust")}`,
				);
			}
			expect(readFileSync(staged, "utf8")).toBe("export {};\n");
		} finally {
			rmSync(join(tmpDir, ".crust"), { recursive: true, force: true });
			rmSync(join(tmpDir, "staged-link"), { force: true });
			rmSync(join(tmpDir, "relayed.ts"), { force: true });
		}
	});

	it("requires each entry to be a file", () => {
		expect(() => entries({ name: "x", bin: { cli: "src" } })).toThrow(
			`package.json bin "cli" entry "src" is not a file: ${join(tmpDir, "src")}`,
		);
	});

	it("rejects command names that differ only by case", () => {
		expect(() => entries({ name: "x", bin: { Tool: "src/cli.ts", tool: "src/admin.ts" } })).toThrow(
			'package.json bin keys "Tool" and "tool" differ only by case.',
		);
	});
});

describe("readCrustConfig", () => {
	it("accepts the documented keys and nothing else", () => {
		expect(readCrustConfig({ name: "x" })).toEqual({});
		expect(
			readCrustConfig({
				crust: {
					runtime: "node",
					artifact: "package",
					targets: ["bun-linux-x64"],
					bunPlugins: ["./p.ts"],
					include: ["t"],
					external: ["typescript"],
					codeCache: false,
					define: { "process.env.APP_RELEASE": "1.2.3", count: 3, debug: false, none: null },
				},
			}),
		).toEqual({
			runtime: "node",
			artifact: "package",
			targets: ["bun-linux-x64"],
			bunPlugins: ["./p.ts"],
			include: ["t"],
			external: ["typescript"],
			codeCache: false,
			define: { "process.env.APP_RELEASE": "1.2.3", count: 3, debug: false, none: null },
		});
		for (const key of ["bunPlugin", "entry", "target", "externals", "defines", "lazy"]) {
			expect(() => readCrustConfig({ crust: { [key]: [] } })).toThrow(
				`Unknown package.json crust key "${key}". Allowed keys: runtime, artifact, targets, bunPlugins, include, external, codeCache, define`,
			);
		}
		for (const codeCache of ["false", 0, null, []]) {
			expect(() => readCrustConfig({ crust: { codeCache } })).toThrow(
				`package.json crust.codeCache must be true or false, got ${JSON.stringify(codeCache)}.`,
			);
		}
		for (const define of ["process.env.X=1", ["process.env.X"], { a: ["1"] }, { a: { b: 1 } }]) {
			expect(() => readCrustConfig({ crust: { define } })).toThrow(
				'package.json crust.define must be an object whose keys are expressions to replace and whose values are strings, numbers, booleans, or null, e.g. { "process.env.APP_RELEASE": "1.2.3" }.',
			);
		}
		for (const external of ["typescript", ["typescript", 1], { typescript: true }]) {
			expect(() => readCrustConfig({ crust: { external } })).toThrow(
				"package.json crust.external must be an array of package names from dependencies",
			);
		}
		expect(() =>
			readCrustConfig({ crust: { external: ["typescript", "esbuild", "typescript"] } }),
		).toThrow('package.json crust.external lists "typescript" more than once.');
		expect(readCrustConfig({ crust: { external: [] } })).toEqual({ external: [] });
		for (const artifact of ["exe", "standalone", "", 1, null]) {
			expect(() => readCrustConfig({ crust: { artifact } })).toThrow(
				`Invalid package.json crust.artifact ${JSON.stringify(artifact)}. Valid artifacts: package, binary`,
			);
		}
		for (const targets of ["bun-linux-x64", []]) {
			expect(() => readCrustConfig({ crust: { targets } })).toThrow(
				"crust.targets must be a non-empty array",
			);
		}
		expect(() => readCrustConfig({ crust: "bun" })).toThrow("crust must be an object");
		expect(() => readCrustConfig({ crust: { bunPlugins: "./p.ts" } })).toThrow(
			"crust.bunPlugins must be an array",
		);
		expect(() => readCrustConfig({ crust: { include: "templates" } })).toThrow(
			"crust.include must be an array",
		);
	});

	it("matches the published JSON schema (schema/package.json)", () => {
		const crust = schema.properties.crust;
		expect(crust.additionalProperties).toBe(false);
		expect(Object.keys(crust.properties)).toEqual([...CRUST_CONFIG_KEYS]);
		expect(crust.properties.runtime.enum).toEqual([...BUILD_RUNTIMES]);
		expect(crust.properties.artifact.enum).toEqual([...ARTIFACT_KINDS]);
		expect(crust.properties.codeCache.type).toBe("boolean");
		expect(Object.keys(crust.properties.define.patternProperties)).toEqual([DEFINE_ENV_KEY.source]);
		expect(crust.properties.targets.items.enum).toEqual([
			...BUN_TARGETS.targets,
			...NODE_TARGETS.targets,
		]);
	});
});

// These fixtures have no tsconfig.json; "build type check" below covers the type check.
const build = (options: BuildOptions) => buildProject({ typecheck: false, ...options });

/** A Node package project, with or without a V8 code cache. */
const codeCachePackage = (codeCache: boolean) => ({
	name: "node-cli",
	crust: { runtime: "node", artifact: "package", codeCache },
});

describe("build", () => {
	// `$&` in the project path checks that reported paths keep it literally.
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-build-api-$&-"));
	const stageDir = join(tmpDir, ".crust");
	const writeProject = (pkg: Record<string, JsonValue>, entry: string) => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		writeFileSync(join(tmpDir, "package.json"), JSON.stringify({ version: "0.1.0", ...pkg }));
		writeFileSync(join(tmpDir, "src", "cli.ts"), entry);
	};

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	it("rejects overlapping builds of one project and releases the guard after success or failure", async () => {
		writeProject(
			{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
			'console.log("hi");\n',
		);
		const alias = join(tmpDir, "alias");
		symlinkSync(tmpDir, alias, "junction");
		const results = await Promise.allSettled([
			build({ cwd: tmpDir, validate: false }),
			build({ cwd: alias, validate: false }),
		]);
		expect(results[0]?.status).toBe("fulfilled");
		expect(results[1]).toMatchObject({
			status: "rejected",
			reason: expect.objectContaining({ message: expect.stringContaining("is already using") }),
		});
		await expect(
			build({
				cwd: tmpDir,
				onLog: () => {
					throw new Error("log failure");
				},
			}),
		).rejects.toThrow("log failure");
		await expect(build({ cwd: tmpDir, validate: false })).resolves.toHaveProperty(
			"stageDir",
			stageDir,
		);
	}, 30_000);

	it("leaves an existing lock and stage untouched and explains manual recovery", async () => {
		writeProject(
			{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
			'console.log("hi");\n',
		);
		const lock = join(tmpDir, ".crust.lock");
		mkdirSync(lock);
		mkdirSync(stageDir);
		writeFileSync(join(stageDir, "kept.txt"), "previous stage");
		await expect(build({ cwd: tmpDir, validate: false })).rejects.toThrow(
			"only after confirming no build, combine or publish is running",
		);
		expect(existsSync(lock)).toBe(true);
		expect(readFileSync(join(stageDir, "kept.txt"), "utf8")).toBe("previous stage");

		// Killed between the swap's two renames: the lock holds the only copy of the previous build.
		rmSync(stageDir, { recursive: true });
		mkdirSync(join(lock, "previous"));
		const realLock = join(realpathSync(tmpDir), ".crust.lock");
		await expect(build({ cwd: tmpDir, validate: false })).rejects.toThrow(
			`It holds the previous build: move ${join(realLock, "previous")} back to ${join(realpathSync(tmpDir), ".crust")} first.`,
		);
		expect(existsSync(join(lock, "previous"))).toBe(true);
	});

	it("stages a node bundle without reports when validate is false and rejects bad options", async () => {
		writeProject(
			{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
			'console.log("hi");\n',
		);
		mkdirSync(stageDir);
		writeFileSync(join(stageDir, "stale.txt"), "from a previous build\n");

		const result = await build({ cwd: tmpDir, validate: false });
		const bundlePath = join(stageDir, "root", "bin", "node-cli.js");
		expect(result).toEqual({
			stageDir,
			artifacts: [
				{ kind: "package-json", path: join(stageDir, "root", "package.json") },
				{ kind: "bundle", path: bundlePath, command: "node-cli" },
			],
		});
		expect(readFileSync(bundlePath, "utf8")).toMatch(/^#!\/usr\/bin\/env node\n/);
		expect(existsSync(join(stageDir, "stale.txt"))).toBe(false);
		const manifest = readJsonObject(join(stageDir, "manifest.json"));
		expect(manifest).toMatchObject({ runtime: "node", artifact: "package" });
		expect(manifest).not.toHaveProperty("build");
		expect(manifest).not.toHaveProperty("embeddedRuntimeVersion");

		// Option validation fails before staging, with the CLI's messages.
		writeFileSync(join(stageDir, "kept.txt"), "kept\n");
		await expect(
			build({ cwd: tmpDir, targets: ["bun-linux-x64"], validate: false }),
		).rejects.toThrow("--target cannot be used with runtime packages");
		await expect(
			build({ cwd: tmpDir, artifact: "binary", targets: ["bun-linux-x64"], validate: false }),
		).rejects.toThrow('Unknown Node target "bun-linux-x64"');
		await expect(
			build({ cwd: tmpDir, envFiles: [".env.missing"], validate: false }),
		).rejects.toThrow("Env file not found");
		expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);
		writeProject({ name: "bun-cli" }, 'console.log("hi");\n');
		mkdirSync(stageDir);
		writeFileSync(join(stageDir, "kept.txt"), "kept\n");
		await expect(build({ cwd: tmpDir, validate: false })).rejects.toThrow(
			"crust build needs an artifact kind",
		);
		await expect(
			build({ cwd: tmpDir, artifact: "binary", targets: ["linux-x64"], validate: false }),
		).rejects.toThrow(
			'Unknown target "linux-x64". Targets must use canonical Bun names. Did you mean "bun-linux-x64"?',
		);
		expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);
	}, 30_000);

	it.skipIf(which("node") === null)(
		"keeps runtime-only guards in commands outside the build snapshot",
		async () => {
			writeProject(
				{ name: "nested-cli", crust: { runtime: "node", artifact: "package" } },
				`import { Crust, execute, defineExtension, run } from ${JSON.stringify(corePath)};
await execute(new Crust("nested-cli").action(async ({ stdout }) => {
	const guard = defineExtension("guard").preRun(() => { throw new Error("denied"); });
	const inner = new Crust("inner").extend(guard).action(() => stdout("unexpected"));
	stdout((await run(inner, [])).status);
}));`,
			);
			await build({ cwd: tmpDir, validate: true });
			const bin = join(stageDir, "root", "bin", "nested-cli.js");
			expect(execFileSync(requireTool("node"), [bin], { encoding: "utf8", timeout: 10_000 })).toBe(
				"failed\n",
			);
		},
		30_000,
	);

	it("keeps the previous stage when bundling fails and reports final paths on success", async () => {
		writeProject(
			{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
			'console.log("first");\n',
		);
		const logged: Array<string> = [];
		const result = await build({
			cwd: tmpDir,
			validate: false,
			onLog: (line) => logged.push(line),
		});
		const bundlePath = join(stageDir, "root", "bin", "node-cli.js");
		expect(result.artifacts.map(({ path }) => path)).toContain(bundlePath);
		expect(logged.some((line) => line.includes(".crust.lock"))).toBe(false);
		expect(logged.some((line) => line.includes(join(".crust", "root", "bin", "node-cli.js")))).toBe(
			true,
		);

		writeFileSync(join(tmpDir, "src", "cli.ts"), 'import "missing-package-for-crust-test";\n');
		await expect(build({ cwd: tmpDir, validate: false })).rejects.toThrow("Build failed for");
		// The code cache launcher runs the bundle from beside it.
		expect(readFileSync(join(stageDir, "root", "bin", "_node-cli.js"), "utf8")).toContain("first");
		expect(existsSync(join(stageDir, "manifest.json"))).toBe(true);
		expect(existsSync(join(tmpDir, ".crust.lock"))).toBe(false);
	}, 30_000);

	it("restores the previous stage when the new one cannot replace it", async () => {
		writeProject(
			{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
			'console.log("first");\n',
		);
		await build({ cwd: tmpDir, validate: false });
		writeFileSync(join(tmpDir, "src", "cli.ts"), 'console.log("second");\n');
		const lockDir = join(realpathSync(tmpDir), ".crust.lock");
		const bundlePath = join(stageDir, "root", "bin", "_node-cli.js");

		failRenameFrom.add(join(lockDir, "stage"));
		try {
			const logged: Array<string> = [];
			await expect(
				build({ cwd: tmpDir, validate: false, onLog: (line) => logged.push(line) }),
			).rejects.toThrow("EXDEV");
			expect(logged.some((line) => line.includes("successfully"))).toBe(false);
			expect(readFileSync(bundlePath, "utf8")).toContain("first");
			expect(existsSync(join(stageDir, "manifest.json"))).toBe(true);
			expect(existsSync(lockDir)).toBe(false);

			// When the previous stage cannot be put back either, the lock keeps it.
			failRenameFrom.add(join(lockDir, "previous"));
			await expect(build({ cwd: tmpDir, validate: false })).rejects.toThrow(
				`nor restore the previous build, which is kept in ${join(lockDir, "previous")}.`,
			);
			expect(
				readFileSync(join(lockDir, "previous", "root", "bin", "_node-cli.js"), "utf8"),
			).toContain("first");
		} finally {
			failRenameFrom.clear();
		}
	}, 30_000);

	// POSIX only: its import() case expects "\n" line ends.
	it.skipIf(process.platform === "win32" || which("node") === null)(
		"runs a Node package through the code cache launcher unless its bundle cannot be a script",
		async () => {
			const cases = [
				[
					{},
					"console.log(import.meta.url.endsWith('/bin/node-cli.js'), import.meta.main);\n",
					"on",
				],
				[{ codeCache: false }, "console.log(true, true);\n", "off: crust.codeCache is false"],
				[
					{},
					'import os, { EOL } from "node:os";\nimport * as path from "path";\nconsole.log(EOL === os.EOL, typeof path.join === "function");\n',
					"on",
				],
				[
					{},
					// Bun inlines an import() it can resolve; one of a computed specifier stays.
					'const name = ["node", "os"].join(":");\nconst { EOL } = await import(name);\nconsole.log(true, EOL === "\\n");\n',
					"on",
				],
				[
					{},
					`const fail = () => { throw new Error("boom"); };
let sync = false;
try { import(fail()); } catch { sync = true; }
const rejected = await import("node:os", { get with() { return fail(); } }).then(() => false, () => true);
console.log(sync, rejected);`,
					"on",
				],
				[
					{},
					"export const value = true;\nconsole.log(value, true);\n",
					"off: its entry has exports",
				],
				[
					{ external: ["fake-native"] },
					// The import makes the entry ESM: Bun bundles one with only require() as CommonJS.
					'import { EOL } from "node:os";\nconst native = require("fake-native");\nconsole.log(EOL === "\\n", native.ok);\n',
					"on",
				],
				[
					{ external: ["fake-native"] },
					'import native from "fake-native";\nconsole.log(true, native.ok);\n',
					"off: it imports fake-native statically",
				],
				[
					// A plugin that fails only where the code cache build answers built-ins; the plain build passes.
					{ bunPlugins: ["./no-builtins.ts"] },
					'import { EOL } from "node:os";\nconsole.log(EOL === "\\n", true);\n',
					"off: its code cache build failed (error: no built-ins here)",
				],
			] as const;
			for (const [crust, entry, line] of cases) {
				writeProject(
					{
						name: "node-cli",
						dependencies: { "fake-native": "^1.0.0" },
						crust: { runtime: "node", artifact: "package", ...crust },
					},
					entry,
				);
				mkdirSync(join(tmpDir, "node_modules", "fake-native"), { recursive: true });
				writeFileSync(
					join(tmpDir, "node_modules", "fake-native", "package.json"),
					'{ "name": "fake-native", "version": "1.0.0" }',
				);
				writeFileSync(
					join(tmpDir, "node_modules", "fake-native", "index.js"),
					"module.exports = { ok: true };\n",
				);
				writeFileSync(
					join(tmpDir, "no-builtins.ts"),
					'export default { name: "no-builtins", setup(build) { build.onLoad({ filter: /.*/, namespace: "crust-node-builtin" }, () => { throw new Error("no built-ins here"); }); } };\n',
				);
				const logged: Array<string> = [];
				await build({ cwd: tmpDir, validate: false, onLog: (text) => logged.push(text) });
				expect(
					logged.flatMap((text) => {
						const said = /· code cache (.*?)\s+\d+(?:\.\d)? (?:B|kB|MB) {2}/.exec(text)?.[1];
						return said === undefined ? [] : [said];
					}),
				).toEqual([line]);
				const bin = join(stageDir, "root", "bin", "node-cli.js");
				expect(existsSync(join(stageDir, "root", "bin", "_node-cli.js"))).toBe(
					line.startsWith("on"),
				);
				expect(
					execFileSync(requireTool("node"), [bin], {
						encoding: "utf8",
						env: {
							PATH: process.env.PATH,
							NODE_DISABLE_COMPILE_CACHE: process.env.NODE_DISABLE_COMPILE_CACHE,
						},
					}),
				).toBe("true true\n");
			}

			// A built-in not every supported Node provides keeps the plain bundle, which fails as it links.
			writeProject(
				{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
				'console.log("before");\nimport missing from "node:crust-missing";\nconsole.log(missing);\n',
			);
			const missingLog: Array<string> = [];
			await build({ cwd: tmpDir, validate: false, onLog: (text) => missingLog.push(text) });
			expect(missingLog.join("")).toContain("off: it imports node:crust-missing statically");
			const missing = spawnSync(
				requireTool("node"),
				[join(stageDir, "root", "bin", "node-cli.js")],
				{
					encoding: "utf8",
					env: {
						PATH: process.env.PATH,
						NODE_DISABLE_COMPILE_CACHE: process.env.NODE_DISABLE_COMPILE_CACHE,
					},
				},
			);
			expect(missing.status).toBe(1);
			expect(missing.stdout).toBe("");
			expect(missing.stderr).toContain("No such built-in module: node:crust-missing");

			// Each module's import.meta.main is its own, as in the plain bundle: only the entry is main.
			writeProject(
				{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
				'import { helperMain } from "./helper.ts";\nif (import.meta.main) console.log("entry main");\nconsole.log(import.meta.main, helperMain);\n',
			);
			writeFileSync(
				join(tmpDir, "src", "helper.ts"),
				'if (import.meta.main) console.log("helper main");\nexport const helperMain = import.meta.main;\n',
			);
			const mainLogged: Array<string> = [];
			await build({ cwd: tmpDir, validate: false, onLog: (text) => mainLogged.push(text) });
			expect(mainLogged.some((text) => text.includes("· code cache on"))).toBe(true);
			expect(
				execFileSync(requireTool("node"), [join(stageDir, "root", "bin", "node-cli.js")], {
					encoding: "utf8",
					env: {
						PATH: process.env.PATH,
						NODE_DISABLE_COMPILE_CACHE: process.env.NODE_DISABLE_COMPILE_CACHE,
					},
				}),
			).toBe("entry main\ntrue false\n");
		},
		60_000,
	);

	// POSIX only: it sets XDG_CACHE_HOME, which Windows does not read.
	it.skipIf(process.platform === "win32" || which("node") === null || which("bun") === null)(
		"reads every import.meta left in a Node package bundle from the launcher, as the plain bundle does",
		async () => {
			const reads = '[import.meta.main, import.meta["main"], import.meta?.main]';
			writeProject(
				codeCachePackage(false),
				`import { helper } from "./helper.ts";\nif (import.meta.main) console.log("entry main");\nconst m = import.meta;\nconsole.log(JSON.stringify({ entry: ${reads}, helper, env: typeof import.meta?.env, url: m.url.endsWith("/bin/node-cli.js"), meta: typeof import.meta }));\n`,
			);
			writeFileSync(
				join(tmpDir, "src", "helper.ts"),
				`export const helper = ${reads};\nif (import.meta.main) console.log("helper main");\n`,
			);
			// Another program that imports the bin, which is then not the main module.
			writeFileSync(join(tmpDir, "importer.mjs"), "await import(process.argv[2]);\n");
			await build({ cwd: tmpDir, validate: false });
			const plainRoot = `${tmpDir}-plain`;
			rmSync(plainRoot, { recursive: true, force: true });
			cpSync(join(stageDir, "root"), plainRoot, { recursive: true });
			writeFileSync(
				join(tmpDir, "package.json"),
				JSON.stringify({ version: "0.1.0", ...codeCachePackage(true) }),
			);
			const logged: Array<string> = [];
			await build({ cwd: tmpDir, validate: false, onLog: (text) => logged.push(text) });
			expect(logged.some((text) => text.includes("· code cache on"))).toBe(true);
			// Node from 24.0.0, which has no import.meta.main, in mise's directory, run by path.
			const installs = join(homedir(), ".local", "share", "mise", "installs", "node");
			const runtimes = new Map<string, string>();
			for (const path of [
				requireTool("node"),
				...(existsSync(installs) ? readdirSync(installs) : []).map((name) =>
					join(installs, name, "bin", "node"),
				),
				requireTool("bun"),
			]) {
				const version = existsSync(path)
					? spawnSync(path, ["--version"], { encoding: "utf8", timeout: 10_000 }).stdout
					: "";
				if (/^v(?:2[4-9]|[3-9]\d)\./.test(version) || path === which("bun")) {
					runtimes.set(realpathSync(path), path);
				}
			}
			// Bun alone would check none of the Node runs this test is for.
			expect(runtimes.size).toBeGreaterThan(1);
			try {
				const run = (root: string, runtime: string, imported: boolean) => {
					const bin = join(root, "bin", "node-cli.js");
					const { stdout, stderr, status } = spawnSync(
						runtime,
						imported ? [join(tmpDir, "importer.mjs"), bin] : [bin],
						{
							encoding: "utf8",
							env: { PATH: process.env.PATH, XDG_CACHE_HOME: join(tmpDir, "cache") },
							timeout: 20_000,
						},
					);
					return { stdout, stderr, status };
				};
				const plain = run(plainRoot, requireTool("node"), false);
				// Bun folds the helper's import.meta.main and import.meta["main"] to false, not its
				// import.meta?.main.
				expect(plain.stdout.split("\n")[0]).toBe("entry main");
				expect(
					JSON.parse(defined(plain.stdout.split("\n")[1], "a second line of output")),
				).toMatchObject({
					entry: [true, true, true],
					helper: [false, false, expect.any(Boolean)],
					url: true,
					meta: "object",
				});
				for (const runtime of runtimes.values()) {
					rmSync(join(tmpDir, "cache"), { recursive: true, force: true });
					// Without a cache, writing it, and reading it.
					for (let i = 0; i < 3; i++) {
						for (const imported of [false, true]) {
							expect(run(join(stageDir, "root"), runtime, imported)).toEqual(
								run(plainRoot, runtime, imported),
							);
						}
					}
				}
			} finally {
				rmSync(plainRoot, { recursive: true, force: true });
			}
		},
		60_000,
	);

	// A binding of the bundle named like the launcher's import.meta must not hide it.
	it.skipIf(process.platform === "win32" || which("node") === null)(
		"reads import.meta from the launcher through a bundle's binding of the same name",
		async () => {
			for (const minify of [false, true]) {
				writeProject(
					{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
					'function read(__crustImportMeta) { const m = import.meta; return m.url; }\nconsole.log(String(read(1)).endsWith("/bin/node-cli.js"));\n',
				);
				const logged: Array<string> = [];
				await build({ cwd: tmpDir, validate: false, minify, onLog: (text) => logged.push(text) });
				expect(logged.some((text) => text.includes("· code cache on"))).toBe(true);
				const { stdout, stderr, status } = spawnSync(
					requireTool("node"),
					[join(stageDir, "root", "bin", "node-cli.js")],
					{
						encoding: "utf8",
						env: { PATH: process.env.PATH, XDG_CACHE_HOME: join(tmpDir, "cache") },
						timeout: 20_000,
					},
				);
				expect({ minify, stdout, stderr, status }).toEqual({
					minify,
					stdout: "true\n",
					stderr: "",
					status: 0,
				});
			}
		},
		60_000,
	);

	// POSIX only: it expects "\n" line ends and sets XDG_CACHE_HOME, which Windows does not read.
	it.skipIf(process.platform === "win32" || which("node") === null || which("bun") === null)(
		"runs a Node package's code cache launcher under Bun, without a cache",
		async () => {
			writeProject(
				{ name: "node-cli", crust: { runtime: "node", artifact: "package" } },
				'import { EOL } from "node:os";\nimport * as path from "node:path";\nawait 0;\nconsole.log(path.basename(import.meta.url), path.basename(import.meta.filename), import.meta.main, EOL === "\\n");\nprocess.exitCode = 3;\n',
			);
			await build({ cwd: tmpDir, validate: false });
			const bin = join(stageDir, "root", "bin", "node-cli.js");
			expect(existsSync(join(stageDir, "root", "bin", "_node-cli.js"))).toBe(true);
			const cache = join(tmpDir, "cache");
			const run = (runtime: string) =>
				spawnSync(runtime, [bin], {
					encoding: "utf8",
					env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache },
					timeout: 20_000,
				});
			const expected = {
				status: 3,
				stdout: "node-cli.js node-cli.js true true\n",
				stderr: "",
			};
			expect(run(requireTool("bun"))).toMatchObject(expected);
			expect(run(requireTool("bun"))).toMatchObject(expected);
			expect(existsSync(cache)).toBe(false);
			expect(run(requireTool("node"))).toMatchObject(expected);
			expect(existsSync(cache)).toBe(true);
		},
		60_000,
	);

	/** The warnings of a Node package build whose entry starts with `shebang`. */
	const shebangWarnings = async (shebang: string) => {
		writeProject(
			{ name: "mixed", crust: { runtime: "node", artifact: "package" } },
			`${shebang}\nconsole.log("hi");\n`,
		);
		const warnings: Array<string> = [];
		await build({
			cwd: tmpDir,
			validate: false,
			onLog: (line, stream) => {
				if (stream === "stderr") {
					warnings.push(line);
				}
			},
		});
		return warnings;
	};

	it("warns when an entry's shebang names another runtime than crust.runtime", async () => {
		expect(await shebangWarnings("#!/usr/bin/env node")).toEqual([]);
		const [warning, ...rest] = await shebangWarnings("#!/usr/bin/env bun");
		expect(rest).toEqual([]);
		expect(warning).toContain(
			'starts with a bun shebang but crust.runtime is "node". The build targets node; a linked command (npm link) still starts bun.',
		);
	}, 60_000);

	it("reports each command's own files as its size when one bin name starts another", async () => {
		writeProject(
			{
				name: "node-cli",
				bin: { "app.dev": "src/cli.ts", "app.esm": "src/esm.ts", app: "src/app.ts" },
				crust: { runtime: "node", artifact: "package" },
			},
			`console.log("${"dev ".repeat(2000)}");\n`,
		);
		writeFileSync(join(tmpDir, "src", "esm.ts"), `console.log("${"esm ".repeat(900)}");\n`);
		writeFileSync(join(tmpDir, "src", "app.ts"), 'console.log("app");\n');
		const logged: Array<string> = [];
		await build({ cwd: tmpDir, validate: false, onLog: (text) => logged.push(text) });
		const bin = join(stageDir, "root", "bin");
		const size = (command: string) =>
			formatSize(
				statSync(join(bin, `${command}.js`)).size + statSync(join(bin, `_${command}.js`)).size,
			);
		expect(
			logged.flatMap((text) => /^✓ Bundle .*?(\S+ k?B) {2}\S+ m?s$/.exec(text)?.[1] ?? []),
		).toEqual([size("app.dev"), size("app.esm"), size("app")]);
		expect(size("app")).not.toBe(size("app.dev"));
	});

	it("stages a root-only Bun runtime package that runs under Bun", async () => {
		writeProject(
			{ name: "bun-pkg", crust: { artifact: "package" }, engines: { bun: ">=99" } },
			'console.log(JSON.stringify({ bun: process.versions.bun ?? null, marker: typeof __CRUST_BUILT__ !== "undefined" }));\n',
		);
		const logged: Array<string> = [];
		await build({ cwd: tmpDir, validate: false, onLog: (line) => logged.push(line) });
		const bundlePath = join(stageDir, "root", "bin", "bun-pkg.js");
		expect(readFileSync(bundlePath, "utf8")).toMatch(/^#!\/usr\/bin\/env bun\n/);
		// engines describes the consumer's Bun for a runtime package; the bundler is not checked against it.
		expect(JSON.parse(readFileSync(join(stageDir, "root", "package.json"), "utf8"))).toMatchObject({
			engines: { bun: ">=99" },
			bin: { "bun-pkg": "bin/bun-pkg.js" },
		});
		expect(logged[0]).toContain("· bun package");
		expect(logged.some((line) => line.includes("Compiler"))).toBe(false);

		const bunPath = requireTool("bun");
		const run = execFileSync(bunPath, [bundlePath], { encoding: "utf8", timeout: 10_000 });
		expect(JSON.parse(run)).toEqual({
			bun: execFileSync(bunPath, ["--version"], { encoding: "utf8", timeout: 10_000 }).trim(),
			marker: true,
		});
	}, 30_000);

	it("selects and validates the binary compiler before staging", async () => {
		writeProject({ name: "engine-cli", engines: { bun: "0.0.1" } }, 'console.log("hi");\n');
		mkdirSync(stageDir);
		writeFileSync(join(stageDir, "kept.txt"), "kept\n");
		const bunPath = requireTool("bun");
		await expect(
			build({ cwd: tmpDir, artifact: "binary", targets: ["bun-linux-x64"], validate: false }),
		).rejects.toThrow(`(${bunPath}) does not satisfy package.json engines.bun "0.0.1"`);
		writeProject({ name: "engine-cli", engines: { bun: "latest" } }, 'console.log("hi");\n');
		mkdirSync(stageDir);
		writeFileSync(join(stageDir, "kept.txt"), "kept\n");
		await expect(
			build({ cwd: tmpDir, artifact: "binary", targets: ["bun-linux-x64"], validate: false }),
		).rejects.toThrow('package.json engines.bun is not a valid semver range: "latest"');
		expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);

		// A missing compiler must not replace the previous stage.
		writeProject({ name: "engine-cli" }, 'console.log("hi");\n');
		mkdirSync(stageDir);
		writeFileSync(join(stageDir, "kept.txt"), "kept\n");
		vi.stubEnv("PATH", "");
		for (const options of [
			{ artifact: "binary", targets: ["bun-linux-x64"] },
			{ artifact: "package" },
		] satisfies Array<BuildOptions>) {
			await expect(build({ cwd: tmpDir, ...options, validate: false })).rejects.toThrow(
				"bun was not found on PATH",
			);
		}
		expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);
		expect(existsSync(join(stageDir, "manifest.json"))).toBe(false);
	}, 30_000);

	// The shim is a POSIX script; the real Node binary builds run in tests/node-exe.integration.test.ts.
	it.skipIf(process.platform === "win32")(
		"selects and validates the node binary compiler and tsdown's requirements before staging",
		async () => {
			const nodePath = requireTool("node");
			const bun = requireTool("bun");
			const nodeBinary = {
				cwd: tmpDir,
				artifact: "binary",
				targets: ["linux-x64"],
				validate: false,
			} as const;
			const project = (engines?: Record<string, string>) => {
				const pkg: JsonObject = { name: "node-exe-cli", crust: { runtime: "node" } };
				if (engines) {
					pkg.engines = engines;
				}
				writeProject(pkg, 'console.log("hi");\n');
				mkdirSync(stageDir);
				writeFileSync(join(stageDir, "kept.txt"), "kept\n");
			};

			project({ node: "0.0.1" });
			await expect(build(nodeBinary)).rejects.toThrow(
				`(${nodePath}) does not satisfy package.json engines.node "0.0.1"`,
			);
			expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);

			// The backend is the project's own: without it nothing is staged.
			project();
			await expect(build(nodeBinary)).rejects.toThrow(
				"tsdown, which builds node standalone binaries, is not installed in ",
			);
			expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);

			// A node inside tsdown's package engines but below its executable minimum,
			// which is read from the project's tsdown under that node.
			linkNodeExeBackend(tmpDir);
			const shimDir = mkdtempSync(join(tmpdir(), "crust-node-shim-"));
			writeFileSync(
				join(shimDir, "node"),
				`#!/bin/sh\nif [ "$1" = --version ]; then echo v24.11.0; exit 0; fi\nexec '${nodePath}' "$@"\n`,
				{ mode: 0o755 },
			);
			try {
				vi.stubEnv("PATH", `${shimDir}:${process.env.PATH}`);
				await expect(build(nodeBinary)).rejects.toThrow(
					/^Node 24\.11\.0 \(.*\) cannot build standalone executables: tsdown \S+'s executable builder requires Node \S+ or later\.\n {2}Binaries embed the selected node's version; crust does not install or upgrade it\./,
				);
				expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);

				rmSync(join(shimDir, "node"));
				symlinkSync(bun, join(shimDir, "bun"));
				vi.stubEnv("PATH", shimDir);
				await expect(build(nodeBinary)).rejects.toThrow(
					"Node is required for node standalone binaries but was not found on PATH.",
				);
			} finally {
				rmSync(shimDir, { recursive: true, force: true });
			}
			expect(existsSync(join(stageDir, "kept.txt"))).toBe(true);
			expect(existsSync(join(stageDir, "manifest.json"))).toBe(false);

			// Node runtime packages need neither tsdown's node nor tsdown: Bun bundles them.
			vi.stubEnv("PATH", dirname(bun));
			await expect(
				build({ cwd: tmpDir, artifact: "package", validate: false }),
			).resolves.toHaveProperty("stageDir", stageDir);
		},
		30_000,
	);

	// A version-manager shim picks the runtime from its working directory, so the
	// version probe must run in the project, where compilation runs, not in the caller's cwd.
	it.skipIf(host === null || process.platform === "win32")(
		"reads the compiler version in the project directory, like compilation",
		async () => {
			const bunPath = requireTool("bun");
			const bunVersion = execFileSync(bunPath, ["--version"], {
				encoding: "utf8",
				timeout: 10_000,
			}).trim();
			writeProject(
				{ name: "shim-cli", engines: { bun: bunVersion } },
				"console.log(process.versions.bun);\n",
			);
			const shimDir = mkdtempSync(join(tmpdir(), "crust-bun-shim-"));
			const project = realpathSync(tmpDir);
			const log = join(shimDir, "calls.log");
			// The real bun inside the project; a different (fake) runtime anywhere else.
			writeFileSync(
				join(shimDir, "bun"),
				`#!/bin/sh\ncwd=$(pwd -P)\necho "$cwd $1" >> '${log}'\n` +
					`if [ "$cwd" = '${project}' ]; then exec '${bunPath}' "$@"; fi\n` +
					`if [ "$1" = --version ]; then echo 0.0.1; exit 0; fi\nexit 1\n`,
				{ mode: 0o755 },
			);
			vi.stubEnv("PATH", `${shimDir}:${process.env.PATH}`);
			try {
				expect(process.cwd()).not.toBe(tmpDir);
				const logged: Array<string> = [];
				const result = await build({
					cwd: tmpDir,
					artifact: "binary",
					validate: false,
					onLog: (line) => logged.push(line),
				});
				expect(
					logged.some((line) =>
						line.startsWith(`✓ Compiler     bun ${bunVersion} (${join(shimDir, "bun")})`),
					),
				).toBe(true);
				const calls = readFileSync(log, "utf8").trim().split("\n");
				expect(calls).toEqual([`${project} --version`, `${project} build`]);
				expect(readJsonObject(join(stageDir, "manifest.json")).embeddedRuntimeVersion).toBe(
					bunVersion,
				);
				const executable = defined(
					result.artifacts.find((artifact) => artifact.kind === "executable"),
					"an executable artifact",
				);
				const embedded = execFileSync(executable.path, [], { encoding: "utf8", timeout: 10_000 });
				expect(embedded.trim()).toBe(bunVersion);
			} finally {
				rmSync(shimDir, { recursive: true, force: true });
			}
		},
		30_000,
	);
});

describe("build type check", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-typecheck-"));
	const stageDir = join(tmpDir, ".crust");
	const bundlePath = join(stageDir, "root", "bin", "typed-cli.js");
	const typescriptDir = dirname(createRequire(import.meta.url).resolve("typescript/package.json"));
	const typescriptVersion = packageVersion(typescriptDir);
	const writeEntry = (entry: string) => writeFileSync(join(tmpDir, "src", "cli.ts"), entry);

	beforeEach(() => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		mkdirSync(join(tmpDir, "node_modules"));
		symlinkSync(typescriptDir, join(tmpDir, "node_modules", "typescript"), "junction");
		writeFileSync(
			join(tmpDir, "package.json"),
			JSON.stringify({
				name: "typed-cli",
				version: "0.1.0",
				crust: { runtime: "node", artifact: "package" },
			}),
		);
		writeFileSync(
			join(tmpDir, "tsconfig.json"),
			JSON.stringify({ compilerOptions: { strict: true, types: [] }, include: ["src"] }),
		);
		writeEntry('export const greeting: string = "first";\n');
	});
	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	it("logs what tsc prints on success one line at a time", async () => {
		const logged: Array<string> = [];
		await buildProject({
			cwd: tmpDir,
			validate: false,
			tscArgs: ["--listFiles"],
			onLog: (line, stream) => stream === "stdout" && logged.push(line),
		});
		// The file list arrives as one record per file, not as one block.
		expect(logged.filter((line) => /src[\\/]cli\.ts/.test(line))).toEqual([
			expect.not.stringContaining("\n"),
		]);
	}, 60_000);

	it("runs the project's tsc before building and keeps the previous stage on errors", async () => {
		const logged: Array<string> = [];
		await buildProject({ cwd: tmpDir, validate: false, onLog: (line) => logged.push(line) });
		expect(
			logged.some((line) =>
				line.startsWith(`✓ Type check   typescript ${typescriptVersion} (tsc --noEmit)`),
			),
		).toBe(true);
		expect(readFileSync(bundlePath, "utf8")).toContain("first");

		writeEntry('export const count: number = "second";\n');
		const failure = buildProject({ cwd: tmpDir, validate: false });
		await expect(failure).rejects.toThrow("src/cli.ts(1,14): error TS2322");
		await expect(failure).rejects.toThrow("pass --no-typecheck to build without type checking");
		expect(readFileSync(bundlePath, "utf8")).toContain("first");
		expect(existsSync(join(stageDir, "manifest.json"))).toBe(true);
		expect(existsSync(join(tmpDir, ".crust.lock"))).toBe(false);

		await buildProject({ cwd: tmpDir, validate: false, typecheck: false });
		expect(readFileSync(bundlePath, "utf8")).toContain("second");
	}, 60_000);

	it("fails without TypeScript or a root tsconfig.json, naming --no-typecheck", async () => {
		rmSync(join(tmpDir, "node_modules"), { recursive: true });
		await expect(buildProject({ cwd: tmpDir, validate: false })).rejects.toThrow(
			`typescript is not installed in ${tmpDir}.\n  Install it as a devDependency, or pass --no-typecheck to build without type checking.`,
		);
		rmSync(join(tmpDir, "tsconfig.json"));
		await expect(buildProject({ cwd: tmpDir, validate: false })).rejects.toThrow(
			`${tmpDir} has no tsconfig.json.\n  Add one, or pass --no-typecheck to build without type checking.`,
		);
		expect(existsSync(stageDir)).toBe(false);
	});

	it("runs a tsc whose package.json has no version and rejects one without bin.tsc", async () => {
		// Its own project directory: require.resolve caches tmpDir's lookup of the real typescript.
		const project = mkdtempSync(join(tmpdir(), "crust-typecheck-fake-tsc-"));
		try {
			cpSync(join(tmpDir, "package.json"), join(project, "package.json"));
			cpSync(join(tmpDir, "tsconfig.json"), join(project, "tsconfig.json"));
			cpSync(join(tmpDir, "src"), join(project, "src"), { recursive: true });
			const fakeTypescript = join(project, "node_modules", "typescript");
			mkdirSync(fakeTypescript, { recursive: true });
			writeFileSync(join(fakeTypescript, "package.json"), JSON.stringify({ name: "typescript" }));
			await expect(buildProject({ cwd: project, validate: false })).rejects.toThrow(
				`${join(fakeTypescript, "package.json")} has no string bin.tsc field.\n  Reinstall typescript, or pass --no-typecheck to build without type checking.`,
			);
			writeFileSync(
				join(fakeTypescript, "package.json"),
				JSON.stringify({ name: "typescript", bin: { tsc: "tsc.js" } }),
			);
			writeFileSync(join(fakeTypescript, "tsc.js"), "process.exit(0);\n");
			const logged: Array<string> = [];
			await buildProject({ cwd: project, validate: false, onLog: (line) => logged.push(line) });
			expect(
				logged.some((line) => line.startsWith("✓ Type check   typescript (tsc --noEmit)")),
			).toBe(true);
		} finally {
			rmSync(project, { recursive: true, force: true });
		}
	}, 60_000);

	it("maps --no-typecheck onto typecheck: false", async () => {
		writeEntry('export const count: number = "second";\n');
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
		try {
			const app = new Crust("test").add(buildCommand);
			const checked = await captureExecute(app, ["build", "--no-validate"]);
			expect(checked.exitCode).toBe(1);
			expect(checked.stderr).toContain("error TS2322");
			const unchecked = await captureExecute(app, ["build", "--no-validate", "--no-typecheck"]);
			expect(unchecked.exitCode, unchecked.stderr).toBe(0);
			expect(unchecked.stdout).not.toContain("Type check");
		} finally {
			cwd.mockRestore();
		}
	}, 60_000);

	it("passes the words after -- to tsc", async () => {
		writeEntry("export function echo(value) {\n\treturn value;\n}\n");
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
		try {
			const app = new Crust("test").add(buildCommand);
			const strict = await captureExecute(app, ["build", "--no-validate"]);
			expect(strict.exitCode).toBe(1);
			expect(strict.stderr).toContain("error TS7006");
			const loose = await captureExecute(app, [
				"build",
				"--no-validate",
				"--",
				"--strict",
				"false",
				"--listFiles",
			]);
			expect(loose.exitCode, loose.stderr).toBe(0);
			expect(loose.stdout).toContain("(tsc --noEmit --strict false --listFiles)");
			// What tsc prints on success, here the files it read, is shown too.
			expect(loose.stdout).toMatch(/src[\\/]cli\.ts/);
			// Nothing runs tsc, so there is nowhere to pass them.
			const skipped = await captureExecute(app, [
				"build",
				"--no-validate",
				"--no-typecheck",
				"--",
				"--strict",
				"false",
			]);
			expect(skipped.exitCode).toBe(1);
			expect(skipped.stderr).toContain("--no-typecheck");
		} finally {
			cwd.mockRestore();
		}
	}, 60_000);
});

/** Runs `crust build` for binaries, without the type check, in `process.cwd()`. */
const buildBinary = (argv: Array<string>) =>
	captureExecute(new Crust("test").add(buildCommand), [
		"build",
		"--artifact",
		"binary",
		"--no-typecheck",
		...argv,
	]);

describe("buildCommand", () => {
	it("rejects a --define without = before building", async () => {
		const result = await captureExecute(new Crust("test").add(buildCommand), [
			"build",
			"--define",
			"process.env.APP_CHANNEL=a=b",
			"--define",
			"process.env.APP_RELEASE",
		]);
		expect(result.exitCode).toBe(2);
		expect(result.stderr).toContain(
			'Failed to parse --define element [1]: expected KEY=VALUE, such as process.env.APP_RELEASE=1.2.3, not "process.env.APP_RELEASE"',
		);
	});

	it("rejects invalid identity before staging, even with --no-validate", async () => {
		const tmpDir = mkdtempSync(join(tmpdir(), "crust-identity-guard-"));
		mkdirSync(join(tmpDir, ".crust"));
		writeFileSync(join(tmpDir, ".crust", "previous.txt"), "kept");
		writeFileSync(join(tmpDir, "cli.ts"), "export {};");
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
		try {
			for (const [identity, message] of [
				[{ name: 42, version: "1" }, "name field must be an npm package name"],
				[{ name: "tool", version: {} }, "non-empty string"],
				[{ name: "tool", version: " " }, "non-empty string"],
				[{ name: "", version: "1" }, "name field must be an npm package name"],
				// A scope without a name would stage `@acme/undefined-linux-x64`.
				[{ name: "@acme", version: "1" }, "name field must be an npm package name"],
				[{ name: "../../evil", version: "1" }, "name field must be an npm package name"],
				[{ name: "Tool", version: "1" }, "name field must be an npm package name"],
			] as const) {
				writeFileSync(
					join(tmpDir, "package.json"),
					JSON.stringify({
						...identity,
						bin: { tool: "cli.ts" },
						crust: { runtime: "node", artifact: "package" },
					}),
				);
				const result = await captureExecute(new Crust("test").add(buildCommand), [
					"build",
					"--no-validate",
				]);
				expect(result.exitCode).toBe(1);
				expect(result.stderr).toContain(message);
				expect(readFileSync(join(tmpDir, ".crust", "previous.txt"), "utf8")).toBe("kept");
			}
		} finally {
			cwd.mockRestore();
			rmSync(tmpDir, { recursive: true, force: true });
		}
	});

	it.skipIf(host === null)(
		"writes Extension build artifacts to .crust/artifacts",
		async () => {
			const tmpDir = mkdtempSync(join(tmpdir(), "crust-artifacts-"));
			rmSync(tmpDir, { recursive: true, force: true });
			mkdirSync(join(tmpDir, "src"), { recursive: true });
			writeFileSync(
				join(tmpDir, "package.json"),
				JSON.stringify({ name: "artifact-cli", version: "0.1.0" }),
			);
			writeFileSync(
				join(tmpDir, "src", "cli.ts"),
				`import { Crust, execute, defineExtension } from ${JSON.stringify(corePath)};\n` +
					`const artifact = defineExtension("artifact").build(() => ["artifact.txt", "second.txt", "third.txt", "fourth.txt"].map((path) => ({ path, content: "built" })));\n` +
					`const empty = defineExtension("empty-extension").build(() => []);\n` +
					`const doc = defineExtension("doc").build(() => [{ path: "doc.txt", content: "built" }]);\n` +
					`await execute(new Crust("artifact-cli").extend(artifact, empty, doc).command("show", {}, (c) => c.action(() => {})));\n`,
			);

			const cwd = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);

			try {
				const result = await captureExecute(new Crust("test").add(buildCommand), [
					"build",
					"--artifact",
					"binary",
					"--no-typecheck",
				]);

				expect(result.exitCode, result.stderr).toBe(0);
				expect(result.stdout).toMatch(/^✓ Snapshot +artifact-cli +[\d.]+ m?s$/m);
				expect(result.stdout).toContain(
					"Commands · artifact-cli\n─ show\n\nGenerated · artifact-cli\n┌ artifact  4 files\n└ doc       1 file\n\n✓ Staged",
				);
				expect(result.stdout).not.toContain("empty-extension");
				expect(readFileSync(join(tmpDir, ".crust", "artifacts", "artifact.txt"), "utf8")).toBe(
					"built",
				);
				// The manifest includes even the hooks that wrote nothing.
				expect(readJsonObject(join(tmpDir, ".crust", "manifest.json")).build).toEqual({
					"artifact-cli": {
						extensions: [
							{
								id: "artifact",
								files: ["artifact.txt", "second.txt", "third.txt", "fourth.txt"],
							},
							{ id: "empty-extension", files: [] },
							{ id: "doc", files: ["doc.txt"] },
						],
					},
				});
				expect(
					existsSync(
						join(
							tmpDir,
							".crust",
							BUN_TARGETS.info[defined(host, "a Bun target for this host")].alias,
							"bin",
						),
					),
				).toBe(true);
			} finally {
				cwd.mockRestore();
				rmSync(tmpDir, { recursive: true, force: true });
			}
		},
		30_000,
	);

	describe.skipIf(host === null)("validated multi-entry builds", () => {
		const tmpDir = mkdtempSync(join(tmpdir(), "crust-multi-entry-"));
		let cwd: MockInstance<typeof process.cwd>;
		/** An entry whose one Extension build hook returns `files`. */
		const writeEntry = (file: string, name: string, files: Record<string, string>) =>
			writeFileSync(
				join(tmpDir, "src", file),
				`import { Crust, execute, defineExtension } from ${JSON.stringify(corePath)};\n` +
					`const hook = defineExtension("hook").build(() => Object.entries(${JSON.stringify(files)}).map(([path, content]) => ({ path, content })));\n` +
					`await execute(new Crust(${JSON.stringify(name)}).extend(hook).action(() => {}));\n`,
			);

		beforeAll(() => {
			mkdirSync(join(tmpDir, "src"), { recursive: true });
			writeFileSync(
				join(tmpDir, "package.json"),
				JSON.stringify({
					name: "multi",
					version: "0.1.0",
					bin: { greet: "src/greet.ts", admin: "src/admin.ts" },
				}),
			);
			cwd = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
		});
		afterAll(() => {
			cwd.mockRestore();
			rmSync(tmpDir, { recursive: true, force: true });
		});

		it("fails when a root command is not named after its bin key, unless --no-validate", async () => {
			writeEntry("greet.ts", "greet", {});
			writeEntry("admin.ts", "greet", {});
			const result = await buildBinary([]);
			expect(result.exitCode).toBe(1);
			expect(result.stderr).toContain(
				`package.json bin "admin" builds ${join(tmpDir, "src", "admin.ts")}, whose root command is named "greet".`,
			);
			expect(existsSync(join(tmpDir, ".crust", "manifest.json"))).toBe(false);

			// --no-validate skips the snapshots, and with them this check and the hooks;
			// the manifest then carries no `build` rather than claiming hooks ran.
			const unchecked = await buildBinary(["--no-validate"]);
			expect(unchecked.exitCode, unchecked.stderr).toBe(0);
			expect(unchecked.stdout).not.toMatch(/Snapshot|Commands ·|Generated ·/);
			expect(readJsonObject(join(tmpDir, ".crust", "manifest.json"))).not.toHaveProperty("build");
			expect(existsSync(join(tmpDir, ".crust", "artifacts"))).toBe(false);

			// The command returns what build() does: what --json prints and typed run() gives.
			expect(
				await runApp(new Crust("test").add(buildCommand), ["build"], {
					flags: { artifact: "binary", typecheck: false, validate: false },
				}),
			).toMatchObject({ status: "completed", result: { stageDir: join(tmpDir, ".crust") } });
		}, 60_000);

		it("rejects case-insensitive cross-entry output before completing the manifest", async () => {
			writeEntry("greet.ts", "greet", { "shared/Config.json": "first" });
			writeEntry("admin.ts", "admin", { "shared/config.json": "second" });
			const result = await buildBinary([]);
			expect(result.exitCode).toBe(1);
			expect(result.stderr).toContain('both bin "greet" and "admin"');
			// The failed build keeps the previous stage, from the --no-validate build above.
			expect(existsSync(join(tmpDir, ".crust", "artifacts"))).toBe(false);
			expect(readJsonObject(join(tmpDir, ".crust", "manifest.json"))).not.toHaveProperty("build");
			expect(existsSync(join(tmpDir, ".crust.lock"))).toBe(false);
		});
	});
});
