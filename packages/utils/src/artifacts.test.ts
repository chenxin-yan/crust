import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { defined } from "../tests/helpers.ts";
import { BUILD_OUT_DIR_ENV, isSourceRun, artifactPath } from "./artifacts.ts";

let tmpDir: string;
let originalArgv1: string | undefined;

beforeEach(async () => {
	// Real, as artifactPath() real-paths argv[1]: a symlinked TMPDIR would spell it differently.
	tmpDir = await realpath(await mkdtemp(join(tmpdir(), "crust-artifacts-")));
	originalArgv1 = process.argv[1];
	vi.stubEnv(BUILD_OUT_DIR_ENV, undefined);
});

afterEach(async () => {
	if (originalArgv1 === undefined) {
		process.argv.length = 1;
	} else {
		process.argv[1] = originalArgv1;
	}
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	await rm(tmpDir, { recursive: true, force: true });
});

function withExecPath<T>(value: string, run: () => T): T {
	const descriptor = defined(
		Object.getOwnPropertyDescriptor(process, "execPath"),
		"an execPath property on process",
	);
	Object.defineProperty(process, "execPath", { ...descriptor, value });
	try {
		return run();
	} finally {
		Object.defineProperty(process, "execPath", descriptor);
	}
}

// Reports a Node single executable application; the real one is in tests/artifacts-runtimes.test.ts.
function withNodeSea<T>(run: () => T): T {
	const original = process.getBuiltinModule.bind(process);
	const getBuiltinModule = vi
		.spyOn(process, "getBuiltinModule")
		.mockImplementation((id) => (id === "node:sea" ? { isSea: () => true } : original(id)));
	try {
		return run();
	} finally {
		getBuiltinModule.mockRestore();
	}
}

describe("artifactPath", () => {
	it("rejects absolute and drive-qualified paths and empty, . or .. segments", () => {
		for (const path of [
			"",
			".",
			"..",
			"/skills",
			"skills/",
			"skills//demo",
			"skills/../x",
			"D:/templates",
			"templates/D:/x",
			"D:templates",
			String.raw`a\..`,
		]) {
			expect(() => artifactPath(path)).toThrow("Artifact path must be names separated by");
		}
	});

	it("resolves next to the executable inside a Bun compiled binary", () => {
		process.argv[1] = join(tmpDir, "elsewhere", "cli.ts");
		// Tests run on Node, which has no Bun global; stand one in.
		vi.stubGlobal("Bun", { main: "/$bunfs/root/cli" });
		const result = withExecPath(join(tmpDir, "bin", "cli"), () => artifactPath("skills"));
		expect(result).toBe(join(tmpDir, "bin", "skills"));
	});

	it("detects a Windows Bun compiled binary even when the crust build marker is set", () => {
		// Windows standalone Bun mounts the embedded entry at B:/~BUN/, not /$bunfs/.
		process.argv[1] = join(tmpDir, "elsewhere", "cli.ts");
		vi.stubGlobal("__CRUST_BUILT__", true);
		vi.stubGlobal("Bun", { main: "B:/~BUN/root/cli.exe" });
		const result = withExecPath(join(tmpDir, "bin", "cli.exe"), () => artifactPath("skills"));
		expect(result).toBe(join(tmpDir, "bin", "skills"));
	});

	it("resolves next to the executable inside a Node SEA over build-only markers", () => {
		process.argv[1] = join(tmpDir, "bin", "cli");
		vi.stubGlobal("__CRUST_BUILT__", true);
		vi.stubEnv(BUILD_OUT_DIR_ENV, join(tmpDir, ".crust", "artifacts"));
		const result = withExecPath(join(tmpDir, "bin", "cli"), () =>
			withNodeSea(() => artifactPath("skills")),
		);
		expect(result).toBe(join(tmpDir, "bin", "skills"));
	});

	it("resolves next to the bundle's bin/ in a Crust-built bundle, ignoring build-only env", async () => {
		await writeFile(join(tmpDir, "package.json"), "{}");
		process.argv[1] = join(tmpDir, "src", "cli.ts");
		vi.stubGlobal("__CRUST_BUILT__", true);
		vi.stubEnv(BUILD_OUT_DIR_ENV, join(tmpDir, "stale-build-output"));
		// `<artifacts.ts dir>/../skills`, as `<bundle>/bin/cli.js` resolves `<bundle>/skills`.
		expect(artifactPath("skills")).toBe(resolve(import.meta.dirname, "..", "skills"));
	});

	it("resolves .crust/root under the nearest package root of argv[1] when running from source", async () => {
		await writeFile(join(tmpDir, "package.json"), "{}");
		await mkdir(join(tmpDir, "src"));
		process.argv[1] = join(tmpDir, "src", "cli.ts");
		await writeFile(process.argv[1], "");
		expect(artifactPath("skills")).toBe(join(tmpDir, ".crust", "root", "skills"));
		// A `:` after more than one letter is no drive: `crust.include` stages such a POSIX name.
		expect(artifactPath("assets:v1")).toBe(join(tmpDir, ".crust", "root", "assets:v1"));
		for (const path of ["templates/base/a.txt", String.raw`templates\base\a.txt`]) {
			expect(artifactPath(path)).toBe(join(tmpDir, ".crust", "root", "templates", "base", "a.txt"));
		}
	});

	it("resolves .crust/root under argv[1] itself when it is a package directory (`node .`)", async () => {
		await writeFile(join(tmpDir, "package.json"), "{}");
		const cli = join(tmpDir, "cli");
		await mkdir(cli);
		await writeFile(join(cli, "package.json"), "{}");
		process.argv[1] = cli;
		expect(artifactPath("skills")).toBe(join(cli, ".crust", "root", "skills"));
	});

	it("resolves source-linked artifacts from the real entrypoint's package, not the consumer", async () => {
		const source = join(tmpDir, "source");
		const consumer = join(tmpDir, "consumer");
		await mkdir(join(source, "src"), { recursive: true });
		await mkdir(join(consumer, "node_modules", ".bin"), { recursive: true });
		await writeFile(join(source, "package.json"), "{}");
		await writeFile(join(consumer, "package.json"), "{}");
		await writeFile(join(source, "src", "cli.ts"), "");
		process.argv[1] = join(consumer, "node_modules", ".bin", "cli");
		await symlink(join(source, "src", "cli.ts"), process.argv[1], "file");
		expect(artifactPath("templates")).toBe(join(source, ".crust", "root", "templates"));
	});

	it("resolves the build output directory while crust build prepares the snapshot", async () => {
		// .crust/root holds the previous build; sections must read what earlier hooks wrote.
		await writeFile(join(tmpDir, "package.json"), "{}");
		await mkdir(join(tmpDir, "src"));
		process.argv[1] = join(tmpDir, "src", "cli.ts");
		await writeFile(process.argv[1], "");
		vi.stubEnv(BUILD_OUT_DIR_ENV, join(tmpDir, ".crust", "artifacts"));
		expect(artifactPath("skills")).toBe(join(tmpDir, ".crust", "artifacts", "skills"));
	});

	it("resolves a path under a crust.include folder to that folder in the project from source", async () => {
		await writeFile(
			join(tmpDir, "package.json"),
			JSON.stringify({
				crust: { include: ["./templates", "assets/icons/", "assets/../docs", "../outside", 1] },
			}),
		);
		await mkdir(join(tmpDir, "src"));
		process.argv[1] = join(tmpDir, "src", "cli.ts");
		await writeFile(process.argv[1], "");
		expect(artifactPath("templates")).toBe(join(tmpDir, "templates"));
		expect(artifactPath("templates/base/a.txt")).toBe(join(tmpDir, "templates", "base", "a.txt"));
		expect(artifactPath("assets/icons/x.png")).toBe(join(tmpDir, "assets", "icons", "x.png"));
		// Normalized like crust build stages it: `assets/../docs` is `docs`, `../outside` is not shipped.
		expect(artifactPath("docs/a.md")).toBe(join(tmpDir, "docs", "a.md"));
		expect(artifactPath("outside")).toBe(join(tmpDir, ".crust", "root", "outside"));
		// Build-only artifacts, and a name that only starts like an include, still come from the last build.
		expect(artifactPath("skills")).toBe(join(tmpDir, ".crust", "root", "skills"));
		expect(artifactPath("assets")).toBe(join(tmpDir, ".crust", "root", "assets"));
		expect(artifactPath("templates-old")).toBe(join(tmpDir, ".crust", "root", "templates-old"));
		// Also while crust build prepares the snapshot, before the folder is staged.
		vi.stubEnv(BUILD_OUT_DIR_ENV, join(tmpDir, ".crust", "artifacts"));
		expect(artifactPath("templates/base")).toBe(join(tmpDir, "templates", "base"));
		expect(artifactPath("skills")).toBe(join(tmpDir, ".crust", "artifacts", "skills"));
	});

	it("reads crust.include past package.json fields that are not JSON data or nest deeply", async () => {
		// `1e400` parses as Infinity; only the root, `crust` and `include` are read.
		const deep = `${"[".repeat(100_000)}${"]".repeat(100_000)}`;
		await writeFile(
			join(tmpDir, "package.json"),
			`{"crust":{"include":["templates"]},"metadata":1e400,"deep":${deep}}`,
		);
		await mkdir(join(tmpDir, "src"));
		process.argv[1] = join(tmpDir, "src", "cli.ts");
		await writeFile(process.argv[1], "");
		expect(artifactPath("templates/base")).toBe(join(tmpDir, "templates", "base"));
	});

	it("reports artifact context for missing or broken source entrypoints", async () => {
		const missing = join(tmpDir, "missing.ts");
		const broken = join(tmpDir, "broken.ts");
		await symlink(missing, broken, "file");
		for (const entrypoint of [missing, broken]) {
			process.argv[1] = entrypoint;
			expect(() => artifactPath("skills")).toThrow(
				`Could not resolve artifact "skills": could not resolve source entrypoint "${entrypoint}".`,
			);
		}
	});

	it("names the entrypoint when no package root is found from source", async () => {
		process.argv[1] = join(tmpDir, "cli.ts");
		await writeFile(process.argv[1], "");
		expect(() => artifactPath("skills")).toThrow(
			`Could not resolve artifact "skills": no package.json was found above entrypoint "${process.argv[1]}".`,
		);
		process.argv.length = 1;
		expect(() => artifactPath("skills")).toThrow("process.argv[1] (unset)");
	});
});

describe("isSourceRun", () => {
	it("is true from source, including while crust build prepares the snapshot", () => {
		expect(isSourceRun()).toBe(true);
		process.env[BUILD_OUT_DIR_ENV] = join(tmpDir, ".crust", "artifacts");
		expect(isSourceRun()).toBe(true);
	});

	it("is false in Crust-built bundles and compiled executables", () => {
		expect(withNodeSea(isSourceRun)).toBe(false);
		vi.stubGlobal("Bun", { main: "/$bunfs/root/cli" });
		expect(isSourceRun()).toBe(false);
		vi.unstubAllGlobals();
		vi.stubGlobal("__CRUST_BUILT__", true);
		expect(isSourceRun()).toBe(false);
	});
});
