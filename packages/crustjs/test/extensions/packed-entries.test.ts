import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

// A project with the shipped package and the peers it names. The package is copied, not linked,
// so nothing resolves from the workspace's node_modules.

const repoRoot = resolve(import.meta.dirname, "../../../..");
const frameworkPkg = resolve(import.meta.dirname, "../..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");

const FLAG = `.flags({ name: { type: "string", prompt: "Name" } })`;

const ROOT_ONLY = `import { defineCommand } from "crustjs";
import { help } from "crustjs/extensions";

defineCommand("acme").extend(help())${FLAG};
`;

const PROMPTS = `import { defineCommand } from "crustjs";
import { prompts } from "crustjs/extensions/prompts";

defineCommand("acme").extend(prompts())${FLAG};
`;

const RESULTS = `import { defineCommand, defineDiagnostic, defineExtension, run, type ResultDecision } from "crustjs";
import { json } from "crustjs/extensions";

const strict = defineDiagnostic("STRICT", () => ({ level: "notice", message: "Strict checks" }));
const checks = defineExtension("acme:checks")
  .flags({ strict: { type: "boolean" } })
  .preRun(({ flags, report }) => { if (flags.strict) report(strict()); })
  .onResult((value, { flags }): ResultDecision | undefined => {
    if (value !== "changed" || !flags.strict) return undefined;
    return { exitCode: 1, print: () => "Changes detected" };
  });

const app = defineCommand("check").extend(checks, json()).action(() => "changed");
console.log(JSON.stringify(await run(app, [], { flags: { strict: true, json: true } })));
`;

const REJECTIONS = `import { defineCommand, defineDiagnostic, defineExtension, run } from "crustjs";

const ready = defineDiagnostic("READY", () => ({ level: "notice", message: "Ready" }));
const direct = defineCommand("direct").action(({ stdout, report }) => {
  stdout("result");
  report(ready());
});
const captured = await run(direct, [], {}, {
  async stdout() { throw new Error("stdout closed"); },
  async stderr() { throw new Error("stderr closed"); },
});
console.log(captured.status, captured.exitCode, captured.diagnostics.length);
for (const fallback of [false, true]) {
  const view = defineExtension("view", { scope: "root" }).renderer(() => ({
    text() {},
    async diag() { throw new Error("fallback failed"); },
    ...(fallback ? null : { async diagnostic() { throw new Error("diagnostic failed"); } }),
  }));
  const result = await run(defineCommand("app").extend(view).action(({ report }) => report(ready())), []);
  console.log(result.status, result.exitCode, result.diagnostics.length);
}
`;

let fixtureDir: string;

beforeAll(() => {
	fixtureDir = mkdtempSync(join(tmpdir(), "crust-extensions-entries-"));
	const scope = join(fixtureDir, "node_modules/@crustjs");
	const installed = join(fixtureDir, "node_modules/crustjs");
	mkdirSync(scope, { recursive: true });
	mkdirSync(installed, { recursive: true });
	cpSync(join(frameworkPkg, "package.json"), join(installed, "package.json"));
	cpSync(join(frameworkPkg, "dist"), join(installed, "dist"), { recursive: true });
	for (const name of ["format", "style", "utils", "prompts", "store", "progress"]) {
		symlinkSync(resolve(repoRoot, "packages", name), join(scope, name));
	}
	writeFileSync(join(fixtureDir, "package.json"), JSON.stringify({ type: "module" }));
	const compilerOptions = {
		strict: true,
		target: "esnext",
		module: "esnext",
		moduleResolution: "bundler",
		noEmit: true,
		skipLibCheck: false,
		typeRoots: [join(repoRoot, "node_modules/@types")],
		types: ["node"],
	};
	for (const [file, source] of Object.entries({
		"root-only": ROOT_ONLY,
		prompts: PROMPTS,
		results: RESULTS,
		rejections: REJECTIONS,
	})) {
		writeFileSync(join(fixtureDir, `${file}.ts`), source);
		writeFileSync(
			join(fixtureDir, `tsconfig.${file}.json`),
			JSON.stringify({ compilerOptions, files: [`${file}.ts`] }),
		);
	}
});

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

const tsc = (project: string) => {
	const result = spawnSync(tscBin, ["-p", project], { cwd: fixtureDir, timeout: 60_000 });
	return { status: result.status, output: result.stdout.toString() + result.stderr.toString() };
};

it("rejects a `prompt` key when only the root entry is imported", () => {
	const result = tsc("tsconfig.root-only.json");
	expect(result.status).not.toBe(0);
	expect(result.output).toMatch(/Unknown property \\"prompt\\"/);
});

it("lets an external Extension decide status without taking over JSON", () => {
	expect(tsc("tsconfig.results.json")).toEqual({ status: 0, output: "" });
	const result = spawnSync(process.execPath, ["results.ts"], {
		cwd: fixtureDir,
		timeout: 30_000,
		encoding: "utf8",
	});
	expect(result.status, result.stderr).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual({
		diagnostics: [{ code: "STRICT", level: "notice", message: "Strict checks" }],
		status: "completed",
		result: "changed",
		exitCode: 1,
		stdout: '"changed"\n',
		stderr: '{"type":"diagnostic","code":"STRICT","level":"notice","message":"Strict checks"}\n',
	});
});

it("keeps a host alive when a live observer, diagnostic renderer or fallback rejects", () => {
	const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "rejections.ts"], {
		cwd: fixtureDir,
		timeout: 30_000,
		encoding: "utf8",
	});
	expect(result.status, result.stderr).toBe(0);
	expect(result.stdout).toBe("completed 0 1\n".repeat(3));
});

it("accepts a `prompt` key once crustjs/extensions/prompts is imported", () => {
	expect(tsc("tsconfig.prompts.json")).toEqual({ status: 0, output: "" });
});
