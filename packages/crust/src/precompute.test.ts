import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it } from "vite-plus/test";

import { build } from "./build.ts";

const packageDir = (name: string) => {
	let dir = dirname(fileURLToPath(import.meta.resolve(name)));
	while (!existsSync(join(dir, "package.json"))) {
		dir = dirname(dir);
	}
	return dir;
};
const node = which("node");

/** An entry whose `greet` flag default, shown by `greet --help`, is `greeting` (source). */
const entry = (greeting: string) =>
	`import { Crust, defineCommand } from "@crustjs/core";\n` +
	`import { help, version } from "@crustjs/extensions";\n` +
	`const greet = defineCommand("greet", { description: "Greet" }, (c) => c.flags({ name: { type: "string", default: ${greeting}, description: "Name" } }).action(({ flags, stdout }) => stdout(flags.name)));\n` +
	`await new Crust("pre", { description: "Precompute test" }).extend(help(), version("1.2.3")).add(greet).execute();\n`;

describe.skipIf(node === null || process.platform === "win32")("precomputed output", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-precompute-"));
	const bin = join(tmpDir, ".crust", "root", "bin");
	const sidecar = join(bin, "pre.precomputed.json");
	const buildProject = async (greeting: string, crust: Record<string, unknown> = {}) => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		mkdirSync(join(tmpDir, "node_modules", "@crustjs"), { recursive: true });
		for (const name of ["@crustjs/core", "@crustjs/extensions"]) {
			symlinkSync(packageDir(name), join(tmpDir, "node_modules", name), "dir");
		}
		writeFileSync(
			join(tmpDir, "package.json"),
			JSON.stringify({
				name: "pre",
				version: "0.1.0",
				crust: { runtime: "node", artifact: "package", ...crust },
			}),
		);
		writeFileSync(join(tmpDir, "src", "cli.ts"), entry(greeting));
		const logged: Array<string> = [];
		await build({ cwd: tmpDir, typecheck: false, onLog: (line) => logged.push(line) });
		return logged.flatMap((line) => (line.includes("Precomputed:") ? [line.trim()] : []));
	};
	const run = (args: Array<string>, env: NodeJS.ProcessEnv = {}) => {
		const { stdout, stderr, status } = spawnSync(node!, [join(bin, "pre.js"), ...args], {
			encoding: "utf8",
			env: { PATH: process.env.PATH, ...env },
			stdio: ["ignore", "pipe", "pipe"],
			timeout: 10_000,
		});
		return { stdout, stderr, status };
	};

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	it("ships help and version beside the bundle, printed as the app prints them", async () => {
		expect(await buildProject('"anon"')).toEqual([
			"Precomputed: 3 output(s) of --help and --version for pre",
		]);
		const outputs = JSON.parse(readFileSync(sidecar, "utf8"));
		expect(Object.keys(outputs)).toEqual(["--help", "--version", "greet\0--help"]);
		for (const argv of [["--help"], ["--version"], ["greet", "--help"]]) {
			const fast = run(argv);
			// FORCE_COLOR=0 skips the precomputed output and colours nothing: the app's own answer.
			expect(fast).toEqual(run(argv, { FORCE_COLOR: "0" }));
			expect(fast.stdout).toBe(outputs[argv.join("\0")]);
		}
		expect(run(["greet"]).stdout).toBe("anon\n");
		// A doctored sidecar proves the check printed it, not the app; other argvs still reach the app.
		writeFileSync(sidecar, JSON.stringify({ ...outputs, "--version": "sidecar\n" }));
		expect(run(["--version"])).toEqual({ stdout: "sidecar\n", stderr: "", status: 0 });
		expect(run(["-h"]).stdout).toBe(outputs["--help"]);
		expect(run(["--version", "--help"]).stdout).not.toBe("sidecar\n");
		rmSync(sidecar);
		expect(run(["--version"])).toEqual(run(["--version"], { FORCE_COLOR: "0" }));
		expect(run(["--version"]).stdout).toBe("pre v1.2.3\n");
	}, 60_000);

	it("stays off when a definition reads an environment variable", async () => {
		expect(await buildProject('process.env.PRE_NAME ?? "anon"')).toEqual([
			"Precomputed: off for pre: it reads PRE_NAME from the environment",
		]);
		expect(existsSync(sidecar)).toBe(false);
		expect(readFileSync(join(bin, "pre.js"), "utf8")).not.toContain("precomputed");
	}, 60_000);

	it("stays off when help depends on the platform", async () => {
		expect(await buildProject('process.platform === "darwin" ? "mac" : "other"')).toEqual([
			"Precomputed: off for pre: `greet --help` prints differently in another directory, environment or platform",
		]);
		expect(existsSync(sidecar)).toBe(false);
	}, 60_000);

	it("stays off when help depends on the working directory", async () => {
		const logged = await buildProject("process.cwd()");
		expect(logged).toEqual([
			"Precomputed: off for pre: `greet --help` prints differently in another directory, environment or platform",
		]);
	}, 60_000);

	it("stays off with crust.precompute false", async () => {
		expect(await buildProject('"anon"', { precompute: false })).toEqual([
			"Precomputed: off for pre: crust.precompute is false",
		]);
		expect(existsSync(sidecar)).toBe(false);
	}, 60_000);
});
