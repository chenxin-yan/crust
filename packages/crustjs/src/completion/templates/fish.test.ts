import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { which } from "@crustjs/utils/process";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../../../../crust/tests/bounded-process.ts";
import { defined } from "../../../tests/completion/helpers.ts";
import { snapshot, Crust } from "../../index.ts";
import type { CompletionCommand } from "../spec.ts";
import { walkCommand } from "../walker.ts";
import { renderFish } from "./fish.ts";
import { posFixture, valueTypeFixture } from "./test-fixtures.ts";

const fixture: CompletionCommand = {
	name: "mycli",
	description: "Test CLI",
	flags: [
		{ name: "help", spellings: ["-h", "--help"], type: "boolean", takesValue: false },
		{ name: "version", spellings: ["-v", "--version"], type: "boolean", takesValue: false },
	],
	args: [],
	subCommands: [
		{
			name: "build",
			description: "Build artifact",
			flags: [
				{
					name: "release",
					spellings: ["-r", "--release", "--optimized", "--no-release", "--no-optimized"],
					type: "boolean",
					takesValue: false,
				},
				{
					name: "target",
					spellings: ["--target", "--platform"],
					type: "string",
					takesValue: true,
					choices: ["browser", "bun", "node"],
				},
			],
			args: [],
			subCommands: [],
		},
		{
			name: "deploy",
			aliases: ["dep"],
			description: "Deploy",
			flags: [],
			args: [],
			subCommands: [
				{
					name: "prod",
					description: "Production deploy",
					flags: [
						{
							name: "env",
							spellings: ["--env"],
							type: "string",
							takesValue: true,
							choices: ["dev", "staging", "prod"],
						},
					],
					args: [],
					subCommands: [],
				},
			],
		},
	],
};

afterEach(reapBoundedProcesses);

describe("renderFish", () => {
	it("disables global file completion before emitting rules", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		// Sole guard that url/json/non-path values don't fall back to
		// filename completion. Bin name is single-quoted as defence-in-depth.
		expect(script).toContain("complete -c 'mycli' -f");
	});

	it("emits subcommand rules gated on __<ident>_path_at_arg at the top level", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		// Top-level rules use the variadic zero offset before the root's
		// child spellings, matching the path at any non-child positional.
		expect(script).toContain(String.raw`-n '__mycli_path_at_arg \'*0\' \'build deploy dep\''`);
		// Build / deploy / deploy-alias rules each carry their own `-a`.
		expect(script).toMatch(/-f -a 'build' -d 'Build artifact'/);
		expect(script).toMatch(/-f -a 'deploy' -d 'Deploy'/);
		expect(script).toMatch(/-f -a 'dep' -d 'Deploy'/);
	});

	it("emits choice flags as one rule per candidate", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		// We deliberately emit one `complete` rule per candidate — fish
		// accumulates them — so we never need to embed a multi-value
		// list inside a single shell-token (which would force
		// triple-nested fish quoting).
		expect(script).toMatch(/-x -l 'target' -a 'browser'/);
		expect(script).toMatch(/-x -l 'target' -a 'bun'/);
		expect(script).toMatch(/-x -l 'target' -a 'node'/);
		expect(script).toMatch(/-x -l 'platform' -a 'browser'/);
		expect(script).toMatch(/-x -l 'platform' -a 'bun'/);
		expect(script).toMatch(/-x -l 'platform' -a 'node'/);
	});

	it("negates deeper subcommand candidates via the helper's leaf-block list", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		// At depth `[deploy]` the leaf-block list is `prod` (its only
		// child); the helper rejects when `prod` has already appeared.
		expect(script).toContain(String.raw`-n '__mycli_path_at_arg \'deploy dep\' \'<*0\' \'prod\''`);
	});

	it("emits boolean flags without -r/-x", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		const rules = script
			.split("\n")
			.filter((line) => /-[sl] '(?:no-)?(?:r|release|optimized)'/.test(line));
		expect(
			rules.map((line) =>
				line
					.match(/ -([sl]) '([^']+)'/)
					?.slice(1)
					.join(" "),
			),
		).toEqual(["s r", "l release", "l optimized", "l no-release", "l no-optimized"]);
		for (const line of rules) {
			expect(line).not.toMatch(/ -(?:r|x)\b/);
		}
	});

	it("emits per-slot positional choice rules gated on `__<ident>_path_at_arg`", () => {
		// Each fixed-slot positional choice should produce one rule per
		// candidate value, conditioned on the new per-arg-index helper.
		// Variadic-with-choices positionals use the `*<N>` spec.
		const spec: CompletionCommand = {
			name: "mp",
			flags: [],
			args: [],
			subCommands: [
				{
					name: "two",
					flags: [],
					args: [
						{
							name: "first",
							type: "string",
							required: true,
							variadic: false,
							choices: ["alpha", "beta"],
						},
						{
							name: "second",
							type: "string",
							required: true,
							variadic: false,
							choices: ["gamma", "delta"],
						},
					],
					subCommands: [],
				},
				{
					name: "vary",
					flags: [],
					args: [
						{
							name: "items",
							type: "string",
							required: false,
							variadic: true,
							choices: ["a", "b"],
						},
					],
					subCommands: [],
				},
			],
		};
		const script = renderFish(spec, "mp", "1.0.0");

		// The per-arg-index helper is emitted exactly once.
		expect(script).toContain("function __mp_path_at_arg");

		// Slot 0 of `two` -> exact spec `0`; one rule per choice value.
		expect(script).toContain(String.raw`-n '__mp_path_at_arg \'two\' \'0\' \'\''`);
		expect(
			script.split("\n").filter((l) => l.includes(String.raw`__mp_path_at_arg \'two\' \'0\'`))
				.length,
		).toBe(2); // one rule per choice value

		// Slot 1 of `two` -> exact spec `1`.
		expect(
			script.split("\n").filter((l) => l.includes(String.raw`__mp_path_at_arg \'two\' \'1\'`))
				.length,
		).toBe(2);

		// `vary`'s variadic arg lives at index 0 and is declared variadic
		// -> spec is `*0` (matches every slot >= 0).
		expect(
			script.split("\n").filter((l) => l.includes(String.raw`__mp_path_at_arg \'vary\' \'*0\'`))
				.length,
		).toBe(2);
	});

	it("offers and routes every doc-model spelling, including one-character aliases", async () => {
		const app = new Crust("mycli")
			.flags({
				port: { type: "number", short: "p", aliases: ["P", "listen"] },
				q: { type: "boolean", aliases: ["Q"], default: true },
			})
			.action(() => {});
		const script = renderFish(walkCommand(await snapshot(app)), "mycli", "1.0.0");
		expect(script).toContain(String.raw`printf '%s\n' '-p' '-P' '--port' '--P' '--listen'`);
		expect(script).toContain(String.raw`printf '%s\n' '-q' '-Q'`);
		const options = script.split("\n").flatMap(
			(line) =>
				line
					.match(/ -([sl]) '([^']+)'/)
					?.slice(1)
					.join(" ") ?? [],
		);
		expect(options).toEqual([
			"s p",
			"s P",
			"l port",
			"l P",
			"l listen",
			"s q",
			"s Q",
			"l q",
			"l Q",
			"l no-q",
			"l no-Q",
		]);
	});

	it("escapes single quotes in descriptions", () => {
		const spec: CompletionCommand = {
			name: "x",
			flags: [
				{
					name: "fancy",
					spellings: ["--fancy"],
					type: "string",
					takesValue: true,
					description: "it's complicated",
				},
			],
			args: [],
			subCommands: [],
		};
		const script = renderFish(spec, "x", "1.0.0");
		// Description goes through `fishSingleQuote`, which produces
		// `'it\'s complicated'` — fish single-quote with `\'` for the
		// embedded apostrophe.
		expect(script).toContain(String.raw`-d 'it\'s complicated'`);
	});
});

describe("renderFish · punctuation shorts and complete functions", () => {
	it("passes a punctuation short to `complete -s` as one quoted character", () => {
		const script = renderFish(
			{
				name: "mycli",
				flags: [
					{ name: "hidden", spellings: ["-.", "--hidden"], type: "boolean", takesValue: false },
					{ name: "quote", spellings: ["-'"], type: "boolean", takesValue: false },
				],
				args: [],
				subCommands: [],
			},
			"mycli",
			"1.0.0",
		);
		expect(script).toContain("-s '.'");
		expect(script).toContain(String.raw`-s '\''`);
	});

	it("offers what `<bin> __complete` prints, with the flag's own word", () => {
		const script = renderFish(
			{
				name: "mycli",
				flags: [
					{
						name: "region",
						spellings: ["--region"],
						type: "string",
						takesValue: true,
						complete: "mycli --region",
					},
				],
				args: [
					{
						name: "service",
						type: "string",
						required: true,
						variadic: false,
						complete: "mycli service",
					},
				],
				subCommands: [],
			},
			"mycli",
			"1.0.0",
		);
		expect(script).toContain(
			`-x -l 'region' -a '(command \\'mycli\\' __complete -- "mycli --region" (commandline -ct | string replace -r -- \\'^--[^=]*=\\' \\'\\') 2>/dev/null)'`,
		);
		expect(script).toContain(
			`-f -a '(command \\'mycli\\' __complete -- "mycli service" (commandline -ct) 2>/dev/null)'`,
		);
	});
});

const fishAvailable = await isFishAvailable();
const describeIfFish = fishAvailable ? describe : describe.skip;

const slot = (name: string, choices: Array<string>): CompletionCommand["args"][number] => ({
	name,
	type: "string",
	required: true,
	variadic: false,
	choices,
});

describeIfFish("renderFish · subprocess completion", () => {
	let scriptPath: string;
	let tmpDir: string;

	beforeAll(async () => {
		tmpDir = await mkdtemp(join(tmpdir(), "tp010-fish-"));
		scriptPath = join(tmpDir, "mycli.fish");
		const script = renderFish(fixture, "mycli", "1.0.0");
		await writeFile(scriptPath, script, "utf8");
	});

	afterAll(async () => {
		await rm(tmpDir, { recursive: true, force: true });
	});

	it("completes root commands, nested commands, and flag choices under fish", async () => {
		for (const [line, expected] of [
			["mycli ", ["build", "dep", "deploy"]],
			["mycli deploy ", ["prod"]],
			["mycli build --target ", ["browser", "bun", "node"]],
		] as const) {
			expect(await fishComplete(scriptPath, line)).toEqual([...expected]);
		}
	});

	it("consumes separate flag values at the routing depth that owns the flag", async () => {
		// `--profile` / `-p` / `--env-name` is a recursive (effective at every
		// depth) value flag; `-q` is a recursive boolean for bundling with
		// `-p`. `--region` is a value flag on `deploy` that `prod` also
		// accepts, `local` lacks, and `shadow` redefines as boolean — Core
		// only descends into a child that parses earlier flags the same way.
		const profile: CompletionCommand["flags"][number] = {
			name: "profile",
			spellings: ["-p", "--profile", "--env-name"],
			type: "string",
			takesValue: true,
		};
		const quiet: CompletionCommand["flags"][number] = {
			name: "quiet",
			spellings: ["-q", "--quiet"],
			type: "boolean",
			takesValue: false,
		};
		const region: CompletionCommand["flags"][number] = {
			name: "region",
			spellings: ["--region"],
			type: "string",
			takesValue: true,
		};
		const specWith = (
			quietFlag: CompletionCommand["flags"][number],
			valueFlag = profile,
		): CompletionCommand => ({
			name: "vcli",
			flags: [valueFlag, quietFlag],
			args: [],
			subCommands: [
				{
					name: "deploy",
					aliases: ["dep"],
					flags: [valueFlag, quietFlag, region],
					args: [],
					subCommands: [
						{
							name: "prod",
							flags: [valueFlag, quietFlag, region],
							args: [slot("first", ["alpha", "beta"]), slot("second", ["gamma", "delta"])],
							subCommands: [],
						},
						{
							name: "local",
							flags: [valueFlag, quietFlag],
							args: [slot("target", ["here"])],
							subCommands: [],
						},
						{
							name: "shadow",
							flags: [
								valueFlag,
								quietFlag,
								{ name: "region", spellings: ["--region"], type: "boolean", takesValue: false },
							],
							args: [slot("target", ["there"])],
							subCommands: [],
						},
					],
				},
			],
		});
		const path = join(tmpDir, "vcli.fish");
		await writeFile(path, renderFish(specWith(quiet), "vcli", "1.0.0"), "utf8");

		for (const [line, expected] of [
			// Separate values before command paths, every spelling.
			["vcli --profile dev deploy ", ["local", "prod", "shadow"]],
			["vcli -p dev dep ", ["local", "prod", "shadow"]],
			["vcli --env-name dev deploy ", ["local", "prod", "shadow"]],
			["vcli -qp dev deploy ", ["local", "prod", "shadow"]],
			// An unknown bundle character is not a boolean prefix: `dev` stays a token.
			["vcli -xp dev deploy ", []],
			// A deeper-depth flag forwards only to children that parse it the same way.
			["vcli deploy --region us prod ", ["alpha", "beta"]],
			["vcli deploy --region us local ", []],
			["vcli deploy --region us shadow ", []],
			// Separate values between positionals keep the slot count.
			["vcli deploy prod alpha --profile dev ", ["delta", "gamma"]],
			["vcli deploy prod -p dev alpha ", ["delta", "gamma"]],
			// Inline values consume nothing further.
			["vcli --profile=dev deploy ", ["local", "prod", "shadow"]],
			["vcli deploy prod -pdev alpha ", ["delta", "gamma"]],
			// `--region` is not a root flag, so `us` is not skipped at the root.
			["vcli --region us deploy ", []],
			// After `--`, flag-shaped tokens are positionals and take no value.
			["vcli deploy prod -- --profile ", ["delta", "gamma"]],
			["vcli deploy prod -- ", ["alpha", "beta"]],
			// Core routes nothing after `--`.
			["vcli -- deploy ", []],
			["vcli -- ", []],
		] as const) {
			const candidates = await fishComplete(path, line);
			expect({ line, candidates }).toEqual({ line, candidates: [...expected] });
		}

		// Core accepts one-character canonical names and aliases as both
		// boolean bundle prefixes and value-taking shorts.
		for (const [variant, variantQuiet, variantProfile] of [
			["boolean-canonical", { ...quiet, name: "q", spellings: ["-q", "--q"] }, profile],
			["boolean-alias", { ...quiet, spellings: ["-q", "--quiet", "--q"] }, profile],
			["value-canonical", quiet, { ...profile, name: "p", spellings: ["-p", "--p", "--env-name"] }],
			["value-alias", quiet, { ...profile, spellings: ["-p", "--profile", "--env-name", "--p"] }],
		] as const) {
			const variantPath = join(tmpDir, `vcli-${variant}.fish`);
			await writeFile(
				variantPath,
				renderFish(specWith(variantQuiet, variantProfile), "vcli", "1.0.0"),
				"utf8",
			);
			for (const [line, expected] of [
				["vcli -p dev deploy ", ["local", "prod", "shadow"]],
				["vcli -qp dev deploy ", ["local", "prod", "shadow"]],
				["vcli deploy prod -p dev alpha ", ["delta", "gamma"]],
				["vcli deploy prod -qp dev alpha ", ["delta", "gamma"]],
				["vcli deploy prod -qpdev alpha ", ["delta", "gamma"]],
				["vcli -xp dev deploy ", []],
			] as const) {
				const candidates = await fishComplete(variantPath, line);
				expect.soft({ variant, line, candidates }).toEqual({
					variant,
					line,
					candidates: [...expected],
				});
			}
		}
	});
});

describe('renderFish · "passthrough"', () => {
	it("gates the command's flags on no positional before the cursor", () => {
		const script = renderFish(
			{
				name: "mycli",
				flags: [{ name: "rm", spellings: ["--rm", "--no-rm"], type: "boolean", takesValue: false }],
				args: [{ name: "argv", type: "string", required: false, variadic: "passthrough" }],
				subCommands: [],
			},
			"mycli",
			"1.0.0",
		);
		expect(script).toContain(`-n '__mycli_path_at_arg \\'<0\\' \\'\\'' -l 'rm'`);
		expect(script).toContain(`-n '__mycli_path_at_arg \\'<0\\' \\'\\'' -l 'no-rm'`);
	});
});

const choice = (
	name: string,
	choices: Array<string>,
	variadic: CompletionCommand["args"][number]["variadic"] = false,
): CompletionCommand["args"][number] => ({
	name,
	type: "string",
	required: false,
	variadic,
	choices,
});

describeIfFish("renderFish · afterDoubleDash", () => {
	it("offers it only after `--`, the other arguments only before, and no flags after", async () => {
		const watch: CompletionCommand["flags"][number] = {
			name: "watch",
			spellings: ["--watch"],
			type: "boolean",
			takesValue: false,
		};
		const spec: CompletionCommand = {
			name: "mycli",
			flags: [],
			args: [],
			subCommands: [
				{
					name: "run",
					flags: [watch],
					args: [
						choice("task", ["lint"]),
						choice("pkgs", ["cli"], true),
						choice("extra", ["fix"], "afterDoubleDash"),
					],
					subCommands: [],
				},
				{
					name: "exec",
					flags: [],
					args: [choice("pod", ["web"]), choice("cmd", ["ls"], "afterDoubleDash")],
					subCommands: [],
				},
				{
					name: "docker",
					flags: [{ ...watch, name: "rm", spellings: ["--rm"] }],
					args: [choice("image", ["alpine"]), choice("command", ["sh"], "passthrough")],
					subCommands: [],
				},
				{
					name: "box",
					flags: [
						{ ...watch, name: "rm", spellings: ["--rm"] },
						{ name: "name", spellings: ["--name"], type: "string", takesValue: true },
					],
					args: [
						choice("image", ["img"]),
						choice("command", ["cmd"]),
						choice("tail", ["tail"], "passthrough"),
					],
					subCommands: [],
				},
			],
		};
		const tmpDir = await mkdtemp(join(tmpdir(), "fish-dd-"));
		try {
			const path = join(tmpDir, "mycli.fish");
			await writeFile(path, renderFish(spec, "mycli", "1.0.0"), "utf8");
			for (const [line, expected] of [
				["mycli run ", ["lint"]],
				["mycli run lint ", ["cli"]],
				["mycli run lint cli cli ", ["cli"]],
				["mycli run lint --w", ["--watch"]],
				["mycli run lint -- ", ["fix"]],
				["mycli run -- x ", ["fix"]],
				["mycli run lint -- --w", []],
				["mycli exec web ", []],
				["mycli exec web -- ", ["ls"]],
				["mycli exec web -- ls ", ["ls"]],
				// A "passthrough" command offers no flags after its first positional.
				["mycli docker --r", ["--rm"]],
				["mycli docker alpine ", ["sh"]],
				["mycli docker alpine --r", []],
				// From the first positional on, every word fills a slot, as Core binds it.
				["mycli box img ", ["cmd"]],
				["mycli box img --rm ", ["tail"]],
				["mycli box img --name x ", ["tail"]],
				["mycli box img -- ", ["tail"]],
				["mycli box -- img -- ", ["tail"]],
				["mycli box --rm --name x img ", ["cmd"]],
				// A lone `-` (stdin) is a positional.
				["mycli box - ", ["cmd"]],
				["mycli box - --r", []],
			] as const) {
				const candidates = await fishComplete(path, line);
				expect({ line, candidates }).toEqual({ line, candidates: [...expected] });
			}
		} finally {
			await rm(tmpDir, { recursive: true, force: true });
		}
	}, 30_000);
});

async function isFishAvailable(): Promise<boolean> {
	// A missing fish skips; a hung one fails at the probe deadline instead of skipping.
	if (which("fish") === null) {
		return false;
	}
	return (await runBoundedProcess("fish", ["--version"], { timeout: 5000 })).exitCode === 0;
}

/** Source the script and list the candidate words fish completes for `line`. */
async function fishComplete(scriptPath: string, line: string): Promise<Array<string>> {
	const driver = `source ${shQuoteForFish(scriptPath)}; complete -C ${shQuoteForFish(line)}`;
	const { exitCode, stdout, stderr } = await runBoundedProcess("fish", ["-c", driver], {
		timeout: 4000,
	});
	expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
	return stdout
		.split("\n")
		.filter((candidate) => candidate !== "")
		.map((candidate) => defined(candidate.split("\t")[0], "a candidate before its description"));
}

function shQuoteForFish(value: string): string {
	return `'${value.replaceAll("'", `'\\''`)}'`;
}

describe("renderFish — url/path/json value-flag handling", () => {
	it("emits __fish_complete_path for path flags", () => {
		const script = renderFish(valueTypeFixture, "mycli", "1.0.0");
		const line = script.split("\n").find((l) => l.includes("-l 'out'"));
		expect(line).toBeDefined();
		expect(line).toContain("-a '(__fish_complete_path)'");
		expect(line).toContain("-r");
	});

	it("does not emit __fish_complete_path for url or json flags", () => {
		const script = renderFish(valueTypeFixture, "mycli", "1.0.0");
		const endpointLine = script.split("\n").find((l) => l.includes("-l 'endpoint'"));
		const configLine = script.split("\n").find((l) => l.includes("-l 'config'"));
		expect(endpointLine).toBeDefined();
		expect(configLine).toBeDefined();
		expect(endpointLine).not.toContain("__fish_complete_path");
		expect(configLine).not.toContain("__fish_complete_path");
	});

	it("emits a positional rule for path args; url/json positionals rely on the global -f suppression", () => {
		const script = renderFish(posFixture, "mycli", "1.0.0");
		// Path positional gets an explicit `(__fish_complete_path)` rule.
		expect(script).toContain("-a '(__fish_complete_path)'");
		// url/json positionals: no explicit rule — the global `-f` keeps
		// file completion off, so suppression is implicit.
		const pathRuleCount = script
			.split("\n")
			.filter((l) => l.includes("__fish_complete_path")).length;
		expect(pathRuleCount).toBe(1);
	});
});
