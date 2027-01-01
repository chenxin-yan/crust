import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

// A stand-in package owns a key on arguments, flags, and commands through `declare module
// "crustjs"`, against the shipped declarations, where the interfaces live in a chunk.

const repoRoot = resolve(import.meta.dirname, "../../..");
const corePkg = resolve(import.meta.dirname, "..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");

const STAND_IN = `import {
	defineExtension,
	type ArgSnapshot,
	type FlagSnapshot,
} from "crustjs";

declare module "crustjs" {
	interface ArgExtras {
		hint?: string;
	}
	interface FlagExtras {
		hint?: string;
	}
	interface ValueFlagExtras {
		suggest?: () => Array<string>;
	}
	interface CommandExtras {
		tool?: false | { readonly readOnly?: true };
	}
}

// Reads its keys from the routed command's snapshot, typed, without a cast.
export const standIn = () =>
	defineExtension("acme:stand-in")
		.owns({
			args: { hint: true },
			flags: { hint: true, suggest: true },
			commands: { tool: true },
		})
		.preRun(({ command, stdout }) => {
			const tool: false | { readonly readOnly?: true } | undefined = command.meta.tool;
			const args: (string | undefined)[] = command.args.map((arg) => arg.hint);
			const flags = Object.entries(command.flags).map(([name, flag]) => [name, flag.hint]);
			const _suggest: (() => Array<string>) | undefined = command.flags.region?.suggest;
			void _suggest;
			stdout(JSON.stringify({ tool, args, flags }));
		});

// A snapshot is frozen, so the keys are read-only too.
export function rewrite(arg: ArgSnapshot, flag: FlagSnapshot) {
	// @ts-expect-error -- read-only
	arg.hint = "other";
	// @ts-expect-error -- read-only
	flag.hint = "other";
}
`;

// A command file that never imports the package: the key is known in every file of the project.
const COMMANDS = `import { defineCommand } from "crustjs";

export const deploy = defineCommand("deploy", { tool: { readOnly: true } })
	.args({ name: "target", type: "string", required: true, hint: "Where to" })
	.flags({ region: { type: "string", hint: "Region" } })
	.action(({ args, flags }) => {
		// The key never changes a value's type.
		const target: string = args.target;
		const region: string | undefined = flags.region;
		return [target, region];
	});

// @ts-expect-error -- the package types the key's value
defineCommand("bad", { tool: true });
// @ts-expect-error -- an unknown key is still a compile error
defineCommand("typo", { tol: false });
// ValueFlagExtras works on value flags and non-boolean exclusive members, not boolean/count/exclusive.
defineCommand("suggest-ok").flags({
	region: { type: "string", suggest: () => ["us"] },
	scope: { type: "exclusive", flags: { org: { type: "string", suggest: () => ["acme"] } } },
});
defineCommand("suggest-bad").flags({
	// @ts-expect-error -- boolean flags do not accept ValueFlagExtras
	quiet: { type: "boolean", suggest: () => [] },
	// @ts-expect-error -- count flags do not accept ValueFlagExtras
	verbose: { type: "count", suggest: () => [] },
	// @ts-expect-error -- exclusive group flags do not accept ValueFlagExtras
	group: { type: "exclusive", suggest: () => [], flags: { a: { type: "string" } } },
});
`;

const APP = `import { defineCommand, execute } from "crustjs";
import { deploy } from "./commands.ts";
import { standIn } from "./stand-in.ts";

await execute(defineCommand("acme", { description: "Acme", tool: { readOnly: true } })
	.extend(standIn())
	.action(() => {})
	.add(deploy)
	.add(
		defineCommand("status", { tool: false }).flags({ watch: { type: "boolean", hint: "Keep watching" } }).action(() => {}),
	));
`;

// The package is in the project, so the key compiles before the command is attached.
const UNOWNED = `import { defineCommand, execute } from "crustjs";
import { deploy } from "./commands.ts";
import "./stand-in.ts";

// @ts-expect-error -- no ancestor owns the keys declared by deploy
await execute(defineCommand("acme").add(deploy));
`;

// The root's metadata takes the key too, and the same check covers it.
const UNOWNED_ROOT = `import { defineCommand, execute } from "crustjs";
import "./stand-in.ts";

// @ts-expect-error -- the package types the key's value on the root too
defineCommand("acme", { tool: true });

// @ts-expect-error -- importing the package is not installing the owner
await execute(defineCommand("acme", { tool: false }).action(() => {}));
`;

// Broad declarations shouldn't turn Core fields into Extension keys.
const INDEXED = `import { defineCommand, snapshot } from "crustjs";
declare module "crustjs" {
	interface FlagExtras { [key: string]: unknown; hint?: string }
	interface ArgExtras { [key: string]: unknown }
}
void snapshot(defineCommand("app").flags({ yes: { type: "boolean" } }).args({ name: "x", type: "string" }));
// @ts-expect-error -- a named key beside the index signature still needs an owner
void snapshot(defineCommand("app").flags({ yes: { type: "boolean", hint: "Yes?" } }));
`;

// A project without the package.
const BARE = `import { defineCommand, defineContext, execute } from "crustjs";

// A generic choices tuple must not defer Context placement, even with no augmentation.
function app<const C extends readonly [string, ...Array<string>]>(choices: C) {
	const env = defineContext("env").flags({ region: { type: "string", choices } }).setup(() => 1);
	return execute(defineCommand("app").provide(env()).add(defineCommand("deploy").use(env)));
}

// @ts-expect-error -- unknown without the package that adds it
defineCommand("acme", { tool: false });

defineCommand("acme").flags({
	// @ts-expect-error -- unknown without the package that adds it
	region: { type: "string", hint: "Region" },
});
`;

let fixtureDir: string;

beforeAll(() => {
	fixtureDir = mkdtempSync(join(tmpdir(), "crust-owned-keys-"));
	mkdirSync(join(fixtureDir, "node_modules"), { recursive: true });
	symlinkSync(corePkg, join(fixtureDir, "node_modules/crustjs"));
	// Without a package.json, Node and TypeScript would read the fixture as CommonJS.
	writeFileSync(join(fixtureDir, "package.json"), JSON.stringify({ type: "module" }));
	for (const [file, source] of Object.entries({
		"stand-in.ts": STAND_IN,
		"commands.ts": COMMANDS,
		"app.ts": APP,
		"unowned.ts": UNOWNED,
		"unowned-root.ts": UNOWNED_ROOT,
		"bare.ts": BARE,
		"indexed.ts": INDEXED,
	})) {
		writeFileSync(join(fixtureDir, file), source);
	}
	const compilerOptions = {
		strict: true,
		target: "esnext",
		module: "esnext",
		moduleResolution: "bundler",
		noEmit: true,
		allowImportingTsExtensions: true,
		skipLibCheck: false,
		types: [],
	};
	writeFileSync(
		join(fixtureDir, "tsconfig.json"),
		JSON.stringify({ compilerOptions, files: ["app.ts", "unowned.ts", "unowned-root.ts"] }),
	);
	for (const name of ["bare", "indexed"]) {
		writeFileSync(
			join(fixtureDir, `tsconfig.${name}.json`),
			JSON.stringify({ compilerOptions, files: [`${name}.ts`] }),
		);
	}
});

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

it.each([
	["types the keys a package adds, and only where it is in the project", "tsconfig.json"],
	["leaves the keys unknown without the package", "tsconfig.bare.json"],
	["checks only named keys in open Extras declarations", "tsconfig.indexed.json"],
])("%s", (_title, project) => {
	const result = spawnSync(tscBin, ["-p", project], { cwd: fixtureDir, timeout: 60_000 });
	expect(result.stdout.toString() + result.stderr.toString()).toBe("");
	expect(result.status).toBe(0);
});

// What a CLI built by `crust build` sees, from source: `__CRUST_BUILT__` defined.
const BUILT = ["--import", "data:text/javascript,globalThis.__CRUST_BUILT__=true"];

function run(file: string, argv: Array<string>, nodeArgs: Array<string> = []) {
	const result = spawnSync(process.execPath, [...nodeArgs, file, ...argv], {
		cwd: fixtureDir,
		timeout: 30_000,
	});
	return {
		status: result.status,
		stdout: result.stdout.toString(),
		stderr: result.stderr.toString(),
	};
}

it("passes the keys to the owning Extension through the snapshot", () => {
	expect(run("app.ts", [])).toEqual({
		status: 0,
		stdout: `${JSON.stringify({ tool: { readOnly: true }, args: [], flags: [] })}\n`,
		stderr: "",
	});
	expect(run("app.ts", ["deploy", "api"])).toEqual({
		status: 0,
		stdout: `${JSON.stringify({ tool: { readOnly: true }, args: ["Where to"], flags: [["region", "Region"]] })}\n`,
		stderr: "",
	});
	expect(run("app.ts", ["status"])).toMatchObject({
		status: 0,
		stdout: `${JSON.stringify({ tool: false, args: [], flags: [["watch", "Keep watching"]] })}\n`,
	});
});

it("reports a key no installed Extension owns from source, and not in a built CLI", () => {
	expect(run("unowned.ts", ["deploy", "api"])).toEqual({
		status: 1,
		stdout: "",
		stderr: 'Error: Command "acme deploy" sets "tool", which no installed Extension owns\n',
	});
	expect(run("unowned.ts", ["deploy", "api"], BUILT)).toMatchObject({ status: 0 });
	expect(run("unowned-root.ts", [])).toEqual({
		status: 1,
		stdout: "",
		stderr: 'Error: Command "acme" sets "tool", which no installed Extension owns\n',
	});
});
