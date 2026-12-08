// A command that never signs in must not pay for `@crustjs/auth`: a client created at module
// level loads none of its Node built-ins until it is used. The fixture is bundled as
// `crust build` bundles a CLI, so a static import of a built-in would be hoisted to the top.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const fixture = join(import.meta.dirname, "fixtures", "startup");
const hasBun = spawnSync("bun", ["--version"]).status === 0;
let built = "";
let home = "";

// The built-ins auth and the store load, from their own code or from the bundle's imports.
const AUTH_BUILTINS = [
	"node:crypto",
	"node:fs/promises",
	"node:http",
	"node:net",
	"node:os",
	"node:path",
	"node:util",
];

// Logs each Node built-in the process imports or gets with process.getBuiltinModule.
const HOOKS = `import { registerHooks } from "node:module";
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.startsWith("node:")) process.stderr.write("loaded " + specifier + "\\n");
		return nextResolve(specifier, context);
	},
});
const getBuiltinModule = process.getBuiltinModule;
process.getBuiltinModule = (id) => {
	process.stderr.write("loaded " + id + "\\n");
	return getBuiltinModule(id);
};
`;

function acme(command: string) {
	const result = spawnSync(
		process.execPath,
		["--import", pathToFileURL(join(built, "hooks.mjs")).href, join(built, "cli.mjs"), command],
		{
			cwd: home,
			encoding: "utf8",
			env: { ...process.env, XDG_STATE_HOME: join(home, "state"), LOCALAPPDATA: home },
			timeout: 30_000,
		},
	);
	if (result.error) {
		throw result.error;
	}
	const loaded: ReadonlyArray<string> = result.stderr.match(/(?<=^loaded )\S+$/gmu) ?? [];
	return { ...result, loaded: AUTH_BUILTINS.filter((name) => loaded.includes(name)) };
}

describe.skipIf(!hasBun)("a built CLI", () => {
	beforeAll(() => {
		built = mkdtempSync(join(fixture, ".built-"));
		home = mkdtempSync(join(tmpdir(), "crust-auth-startup-"));
		writeFileSync(join(built, "hooks.mjs"), HOOKS);
		const result = spawnSync(
			"bun",
			[
				"build",
				join(fixture, "cli.ts"),
				"--target=node",
				"--define",
				"__CRUST_BUILT__=true",
				"--external",
				"@napi-rs/keyring",
				"--outfile",
				join(built, "cli.mjs"),
			],
			{ encoding: "utf8", timeout: 60_000 },
		);
		if (result.status !== 0) {
			throw new Error(`The fixture did not build: ${result.stderr}`);
		}
	});

	afterAll(() => {
		rmSync(built, { recursive: true, force: true });
		rmSync(home, { recursive: true, force: true });
	});

	it("loads no built-in of auth for a command that never signs in", () => {
		const { status, stdout, stderr, loaded } = acme("ping");
		expect(status, stderr).toBe(0);
		expect(stdout).toBe("pong\n");
		expect(loaded).toEqual([]);
	});

	it("loads them when a command asks for a token", () => {
		const { status, stdout, stderr, loaded } = acme("token");
		expect(status, stderr).toBe(0);
		expect(stdout).toContain("LoginRequiredError");
		expect(loaded).toEqual(expect.arrayContaining(["node:crypto", "node:path"]));
	});
});
