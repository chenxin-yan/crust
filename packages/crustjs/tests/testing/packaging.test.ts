import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// Install tarballs outside the workspace so symlinks cannot mask missing peers.

const repoRoot = resolve(import.meta.dirname, "../../../..");
const frameworkPkg = resolve(import.meta.dirname, "../..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");

const CONSUMER = `import { Crust } from "crustjs";
import { commandInputSchema } from "crustjs/tooling";
import { completion } from "crustjs/completion";
import { defineConfig } from "crustjs/config";
import { defineEnv } from "crustjs/env";
import { help } from "crustjs/extensions";
import { prompts } from "crustjs/extensions/prompts";
import { man } from "crustjs/man";
import { defineApi } from "crustjs/openapi";
import { skills } from "crustjs/skills";
import { captureExecute, type CapturedExecute } from "crustjs/testing";
import { type InteractiveRun, runInteractive } from "crustjs/testing/interactive";

for (const api of [commandInputSchema, defineEnv, defineApi, man, skills]) {
	if (typeof api !== "function") throw new Error("Missing public entry");
}
const config = defineConfig({ name: "packed", user: { region: { type: "string" } } });
const app = new Crust("packed", { version: "1.0.0" })
	.extend(help(), completion(), prompts(), config.extension)
	.flags({ region: { ...config.flag("region"), complete: () => ["eu"], prompt: "Region?" } })
	.action(({ stdout }) => stdout("packed-root-ok"));
const captured: CapturedExecute = await captureExecute(
	app,
	[],
);
if (captured.exitCode !== 0 || captured.stdout !== "packed-root-ok\\n") {
	throw new Error(JSON.stringify(captured));
}
console.log("packed-root-ok");

const run: InteractiveRun = runInteractive(
	new Crust("packed").action(({ stderr }) => stderr("Hello, Ada!")),
	[],
);
await run.waitFor(/Hello, Ada!/);
await run.done;
console.log("packed-interactive-ok");
`;

const PROMPT_CONSUMER = `import { input } from "@crustjs/prompts";
import {
	createPromptIO, encodeKey, renderPrompt,
	type Key, type NamedKey, type PromptTestIO, type RenderedPrompt,
} from "@crustjs/prompts/testing";

const enter: NamedKey = "return";
const key: Key = enter;
if (encodeKey(key) !== "\\r") throw new Error("encodeKey");
const tty: PromptTestIO = createPromptIO();
tty.io.output.write("hello");
if (tty.screen() !== "hello") throw new Error("screen");
const prompt: RenderedPrompt<string> = renderPrompt(input, { message: "Name?" });
prompt.type("Ada");
prompt.keys(enter);
if (await prompt.answer !== "Ada") throw new Error("answer");
console.log("packed-prompts-ok");
`;

let workRoot: string;
const standalone = ["utils", "style", "format", "prompts"];
const framework = [...standalone, "crustjs", "store", "progress"];
const tarballs = new Map<string, string>();

function pack(name: string): void {
	const result = spawnSync(
		"pnpm",
		["pack", "--ignore-scripts", "--json", "--pack-destination", join(workRoot, "packs")],
		{ cwd: join(repoRoot, "packages", name), timeout: 60_000 },
	);
	if (result.status !== 0) {
		throw new Error(`pnpm pack failed for ${name}:\n${result.stderr.toString()}`);
	}
	// `pnpm pack --json` reports the tarball path as `filename`.
	const packed: unknown = JSON.parse(result.stdout.toString());
	if (
		typeof packed !== "object" ||
		packed === null ||
		!("filename" in packed) ||
		typeof packed.filename !== "string"
	) {
		throw new Error(`pnpm pack reported no tarball for ${name}:\n${result.stdout.toString()}`);
	}
	const { filename } = packed;
	expect(filename).toMatch(/\.tgz$/);
	tarballs.set(name, filename);
}

function createConsumer(source: string, packages: Array<string>): string {
	const dir = mkdtempSync(join(workRoot, "consumer-"));
	const modules = join(dir, "node_modules");
	for (const [name, tarball] of tarballs) {
		if (!packages.includes(name)) {
			continue;
		}
		const dest = name === "crustjs" ? join(modules, name) : join(modules, "@crustjs", name);
		mkdirSync(dest, { recursive: true });
		const untar = spawnSync("tar", ["-xzf", tarball, "-C", dest, "--strip-components=1"], {
			timeout: 30_000,
		});
		if (untar.status !== 0) {
			throw new Error(`tar failed for ${name}:\n${untar.stderr.toString()}`);
		}
	}
	writeFileSync(join(dir, "consumer.ts"), source);
	writeFileSync(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				module: "esnext",
				moduleResolution: "bundler",
				target: "esnext",
				lib: ["esnext"],
				types: [join(repoRoot, "node_modules/@types/node")],
				strict: true,
				noEmit: true,
				skipLibCheck: false,
			},
			include: ["consumer.ts"],
		}),
	);
	return dir;
}

function run(file: string, args: Array<string>, cwd: string) {
	const result = spawnSync(file, args, { cwd, timeout: 60_000 });
	return {
		stderr: result.stderr.toString(),
		stdout: result.stdout.toString(),
		status: result.status,
	};
}

beforeAll(() => {
	// Mirrors core's declaration-emission fallback: never rebuild an existing dist
	// (sibling tests import it in parallel); build only on a fresh checkout.
	if (!existsSync(join(frameworkPkg, "dist/index.d.ts"))) {
		const build = spawnSync("bun", ["run", "build"], { cwd: frameworkPkg, timeout: 120_000 });
		if (build.status !== 0) {
			throw new Error(
				`testing build failed:\n${build.stdout.toString()}\n${build.stderr.toString()}`,
			);
		}
	}
	workRoot = mkdtempSync(join(tmpdir(), "crust-testing-packed-"));
	mkdirSync(join(workRoot, "packs"));
	for (const name of framework) {
		pack(name);
	}
});

afterAll(() => {
	rmSync(workRoot, { recursive: true, force: true });
});

describe("packed testing entries", () => {
	it.each([
		{
			name: "prompts/testing without core or testing",
			source: PROMPT_CONSUMER,
			packages: standalone,
			stdout: "packed-prompts-ok\n",
		},
		{
			name: "testing and testing/interactive with core and prompts",
			source: CONSUMER,
			packages: framework,
			stdout: "packed-root-ok\npacked-interactive-ok\n",
		},
	])("runs and typechecks $name", ({ source, packages, stdout }) => {
		const dir = createConsumer(source, packages);
		expect(run("bun", ["consumer.ts"], dir)).toEqual({
			stderr: "",
			stdout,
			status: 0,
		});
		expect(run(tscBin, ["-p", "."], dir)).toEqual({ stderr: "", stdout: "", status: 0 });
	});
});
