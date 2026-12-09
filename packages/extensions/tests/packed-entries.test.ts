import { spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

// Projects with the shipped package and the peers each names. The package is copied, not linked,
// so nothing resolves from the workspace's node_modules.

const repoRoot = resolve(import.meta.dirname, "../../..");
const extensionsPkg = resolve(import.meta.dirname, "..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");

const FLAG = `.flags({ name: { type: "string", prompt: "Name" } })`;

const ROOT_ONLY = `import { Crust } from "@crustjs/core";
import { help } from "@crustjs/extensions";

new Crust("acme").extend(help())${FLAG};
`;

const PROMPTS = `import { Crust } from "@crustjs/core";
import { prompts } from "@crustjs/extensions/prompts";

new Crust("acme").extend(prompts())${FLAG};
`;

const HELP_VERSION = `import { Crust } from "@crustjs/core";
import { help, version } from "@crustjs/extensions";

await new Crust("acme", { version: "1.0.0" })
	.extend(help(), version())
	.action(({ stdout }) => stdout("ok"))
	.execute();
`;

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

/** A project holding the package, `peers` linked from the workspace, and one tsconfig per source. */
function project(peers: ReadonlyArray<string>, sources: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-extensions-entries-"));
	const scope = join(dir, "node_modules/@crustjs");
	mkdirSync(join(scope, "extensions"), { recursive: true });
	cpSync(join(extensionsPkg, "package.json"), join(scope, "extensions/package.json"));
	cpSync(join(extensionsPkg, "dist"), join(scope, "extensions/dist"), { recursive: true });
	for (const name of peers) {
		symlinkSync(resolve(repoRoot, "packages", name), join(scope, name));
	}
	writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
	for (const [file, source] of Object.entries(sources)) {
		writeFileSync(join(dir, `${file}.ts`), source);
		writeFileSync(
			join(dir, `tsconfig.${file}.json`),
			JSON.stringify({ compilerOptions, files: [`${file}.ts`] }),
		);
	}
	return dir;
}

let withPeers: string;
let withoutPeers: string;

beforeAll(() => {
	withPeers = project(["core", "style", "utils", "prompts", "store"], {
		"root-only": ROOT_ONLY,
		prompts: PROMPTS,
	});
	withoutPeers = project(["core", "style", "utils"], { "help-version": HELP_VERSION });
});

afterAll(() => {
	rmSync(withPeers, { recursive: true, force: true });
	rmSync(withoutPeers, { recursive: true, force: true });
});

const tsc = (dir: string, file: string) => {
	const result = spawnSync(tscBin, ["-p", `tsconfig.${file}.json`], { cwd: dir, timeout: 60_000 });
	return { status: result.status, output: result.stdout.toString() + result.stderr.toString() };
};

it("rejects a `prompt` key when only the root entry is imported", () => {
	const result = tsc(withPeers, "root-only");
	expect(result.status).not.toBe(0);
	expect(result.output).toMatch(/Unknown property \\"prompt\\"/);
});

it("accepts a `prompt` key once @crustjs/extensions/prompts is imported", () => {
	expect(tsc(withPeers, "prompts")).toEqual({ status: 0, output: "" });
});

it("declares @crustjs/prompts and @crustjs/store as optional peers, not dependencies", () => {
	const manifest: unknown = JSON.parse(readFileSync(join(extensionsPkg, "package.json"), "utf8"));
	for (const peer of ["@crustjs/prompts", "@crustjs/store"]) {
		expect(manifest).not.toHaveProperty(["dependencies", peer]);
		expect(manifest).toHaveProperty(["peerDependenciesMeta", peer, "optional"], true);
	}
});

it("type-checks a root-entry CLI without @crustjs/prompts or @crustjs/store", () => {
	expect(tsc(withoutPeers, "help-version")).toEqual({ status: 0, output: "" });
});

it("bundles a root-entry CLI without @crustjs/prompts or @crustjs/store", () => {
	const result = spawnSync(
		"bun",
		["build", "help-version.ts", "--target=node", "--outfile", "out.js"],
		{ cwd: withoutPeers, encoding: "utf8", timeout: 60_000 },
	);
	expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
});
