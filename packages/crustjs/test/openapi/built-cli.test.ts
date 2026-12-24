// A URL spec in the four artifact types `crust build` makes: the bundle leaves the spec out, and
// each artifact reads the data files the build hook wrote to its data directory: the index and the
// root commands' file for the generated commands, the spec for `api --list`.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { which } from "@crustjs/utils/process";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { app } from "../fixtures/openapi/built-cli/app.ts";
import { clientApp } from "../fixtures/openapi/built-cli/client.ts";
import { runBuildHooks } from "../support/build-hooks.ts";
import { portOf } from "../support/openapi.ts";

const fixture = join(import.meta.dirname, "../fixtures/openapi/built-cli");
// `node --build-sea` exists from Node 25.5.
const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
const canBuildSea = process.platform === "linux" && (major > 25 || (major === 25 && minor >= 5));
const listed = "GET /users listUsers List the users (built-cli-marker)\n";

let root = "";
let data = new Map<string, string>();
let server: Server | undefined;
let baseUrl = "";

/**
 * Runs the generated `list-users` command of `entry` (with `runtime`, if given) against the local
 * API; asynchronous, so this process's server can answer.
 */
async function listUsers(entry: string, runtime?: string, cwd = root) {
	const [file, args] = runtime === undefined ? [entry, []] : [runtime, [entry]];
	const { stdout } = await promisify(execFile)(file, [...args, "list-users"], {
		cwd,
		env: { ...process.env, ACME_BASE_URL: baseUrl },
		timeout: 60_000,
	});
	return stdout;
}
const users = `${JSON.stringify([{ id: "1" }], null, 2)}\n`;

function run(command: string, args: ReadonlyArray<string>, cwd = root) {
	const result = spawnSync(command, args, {
		cwd,
		env: { ...process.env, ACME_BASE_URL: baseUrl },
		encoding: "utf8",
		timeout: 60_000,
	});
	if (result.error) {
		throw result.error;
	}
	return result;
}

/** `bun build` of the fixture entry as `crust build` runs it: the build marker defined. */
function bundleEntry(source: string, outfile: string, ...options: Array<string>) {
	const result = run("bun", [
		"build",
		join(fixture, source),
		"--define",
		"__CRUST_BUILT__=true",
		"--outfile",
		outfile,
		...options,
	]);
	expect(result.status, result.stderr).toBe(0);
	return outfile;
}

function bundle(outfile: string, ...options: Array<string>) {
	return bundleEntry("cli.ts", outfile, ...options);
}

/** Writes the build hook’s files to `dir`’s data directory. */
function shipData(dir: string, files = data) {
	for (const [path, content] of files) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), content);
	}
}

describe.skipIf(!which("bun"))("a URL spec in a built CLI", () => {
	beforeAll(async () => {
		root = mkdtempSync(join(tmpdir(), "crust-openapi-built-"));
		const { files, error } = await runBuildHooks(app);
		if (error !== undefined) {
			throw new Error(`The build hooks failed: ${error}`);
		}
		// Checked before any test ships them: `shipData` writes each path as given.
		assert.deepEqual(
			[...files.keys()].toSorted(),
			["openapi/index.json", "openapi/root.json", "openapi/spec.json"],
			"the build hooks' data files",
		);
		data = files;
		server = createServer((request, response) => {
			response.setHeader("content-type", "application/json");
			response.end(request.url === "/users" ? '[{"id":"1"}]' : "null");
		}).listen(0, "127.0.0.1");
		await once(server, "listening");
		baseUrl = `http://127.0.0.1:${portOf(server)}`;
	});

	afterAll(() => {
		server?.closeAllConnections();
		server?.close();
		rmSync(root, { recursive: true, force: true });
	});

	it.each([
		["Node", "node", process.execPath],
		["Bun", "bun", "bun"],
	])(
		"runs from a %s bundle that leaves the spec out",
		async (_, target, runtime) => {
			const installed = join(root, `${target}-bundle`);
			const entry = bundle(join(installed, "bin", "cli.js"), `--target=${target}`);
			const text = readFileSync(entry, "utf8");
			expect(text).not.toContain("built-cli-marker");
			// The build hook's spec slicing and the source-only JSONC reader are left out too.
			for (const name of ["specDataFiles", "sliceSpec", "parseJsonc"]) {
				expect(text).not.toContain(name);
			}

			// Without its index the CLI has no generated commands, and every invocation says why. One
			// that is a usage error without them (`--help` here has no `help()`) still exits 2.
			for (const [argv, status] of [
				[["--help"], 2],
				[["api", "--list"], 1],
				[["api", "preview", "list-users"], 1],
				[["list-users"], 2],
			] as const) {
				expect(run(runtime, [entry, ...argv])).toMatchObject({
					stdout: "",
					stderr: `Error: api: the OpenAPI data was not found at "${join(installed, "openapi", "index.json")}". Run \`crust build\` first, and ship its "openapi" directory with the CLI.\n`,
					status,
				});
			}

			shipData(installed);
			expect(run(runtime, [entry, "api", "--list"])).toMatchObject({ stdout: listed, status: 0 });
			const preview = run(runtime, [entry, "api", "preview", "list-users"]);
			expect(preview.status, preview.stderr).toBe(0);
			expect(JSON.parse(preview.stdout)).toMatchObject({ method: "GET", url: `${baseUrl}/users` });
			expect(await listUsers(entry, runtime)).toBe(users);
		},
		60_000,
	);

	it("runs a client-only call from the shipped spec without a command index", async () => {
		const { files, error } = await runBuildHooks(clientApp);
		expect(error).toBeUndefined();
		expect([...files.keys()]).toEqual(["openapi/spec.json"]);
		const installed = join(root, "client-only");
		const entry = bundleEntry("client.ts", join(installed, "bin", "cli.js"), "--target=node");
		shipData(installed, files);
		expect(await listUsers(entry, process.execPath)).toBe(users);
	}, 60_000);

	it("runs from a Bun executable with its data directory beside it", async () => {
		const executable = bundle(join(root, "bun-exe", "cli"), "--compile");
		shipData(dirname(executable));

		expect(run(executable, ["api", "--list"], tmpdir())).toMatchObject({
			stdout: listed,
			stderr: "",
			status: 0,
		});
		expect(await listUsers(executable, undefined, tmpdir())).toBe(users);
	}, 60_000);

	it.skipIf(!canBuildSea)(
		"runs from a Node single executable application with its data directory beside it",
		async () => {
			const dir = join(root, "node-exe");
			const entry = bundle(join(dir, "cli.mjs"), "--target=node", "--format=esm");
			const executable = join(dir, "bin", "cli");
			mkdirSync(dirname(executable));
			writeFileSync(
				join(dir, "sea.json"),
				JSON.stringify({
					main: entry,
					mainFormat: "module",
					output: executable,
					disableExperimentalSEAWarning: true,
				}),
			);
			const sea = run(process.execPath, ["--build-sea", join(dir, "sea.json")]);
			expect(sea.status, sea.stderr).toBe(0);
			shipData(dirname(executable));

			expect(run(executable, ["api", "--list"], tmpdir())).toMatchObject({
				stdout: listed,
				stderr: "",
				status: 0,
			});
			expect(await listUsers(executable, undefined, tmpdir())).toBe(users);
		},
		60_000,
	);

	it("reads the pinned file itself from source", async () => {
		expect(run("bun", [join(fixture, "cli.ts"), "api", "--list"])).toMatchObject({
			stdout: listed,
			status: 0,
		});
		expect(await listUsers(join(fixture, "cli.ts"), "bun")).toBe(users);
	}, 60_000);
});
