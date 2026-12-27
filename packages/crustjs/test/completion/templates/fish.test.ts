import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { which } from "@crustjs/utils/process";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../../../../crust/test/support/bounded-process.ts";
import type { CompletionCommand } from "../../../src/completion/spec.ts";
import { renderFish } from "../../../src/completion/templates/fish.ts";
import { walkCommand } from "../../../src/completion/walker.ts";
import { snapshot, defineCommand } from "../../../src/index.ts";
import { posFixture, valueTypeFixture } from "../../fixtures/completion.ts";
import { defined } from "../../support/helpers.ts";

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

const choice = (
	name: string,
	choices: Array<string>,
	variadic: CompletionCommand["args"][number]["variadic"] = false,
): CompletionCommand["args"][number] => ({
	name,
	type: "string",
	variadic,
	choices,
});

async function nestedTools() {
	const left = defineCommand("tool-a", { aliases: ["a"] }).add(
		defineCommand("build", { aliases: ["b"] }),
		defineCommand("check"),
	);
	const right = defineCommand("tool_a").add(defineCommand("push"), defineCommand("pull"));
	return walkCommand(await snapshot(defineCommand("mycli").add(left, right)));
}

afterEach(reapBoundedProcesses);

describe("renderFish", () => {
	it("disables global file completion before emitting rules", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		expect(script.split("\n").find((line) => line.startsWith("complete -c "))).toBe(
			"complete -c 'mycli' -f",
		);
	});

	it("shares one routing check across sibling commands and aliases", () => {
		const script = renderFish({ ...fixture, flags: [] }, "mycli", "1.0.0");
		// Repeating the sibling list in each rule makes the script grow quadratically.
		expect(script.match(/build deploy dep/g)).toHaveLength(1);
		expect(script).toContain("__mycli_path_at_arg '<*0' 'build deploy dep'");
		const gate = "-n '__mycli:subcommands'";
		expect(script).toContain(`${gate} -f -a 'build' -d 'Build artifact'`);
		expect(script).toContain(`${gate} -f -a 'deploy' -d 'Deploy'`);
		expect(script).toContain(`${gate} -f -a 'dep' -d 'Deploy'`);
	});

	it("keeps punctuation distinct in the names of nested routing checks", async () => {
		const script = renderFish(await nestedTools(), "mycli", "1");
		expect(script).toContain("-n '__mycli:subcommands:tool-a' -f -a 'build'");
		expect(script).toContain("-n '__mycli:subcommands:tool_a' -f -a 'push'");
	});

	it("emits choice flags as one rule per candidate", () => {
		const script = renderFish(fixture, "mycli", "1.0.0");
		for (const name of ["target", "platform"]) {
			for (const value of ["browser", "bun", "node"]) {
				expect(script).toContain(`-x -l '${name}' -a '${value}'`);
			}
		}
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
					args: [choice("first", ["alpha", "beta"]), choice("second", ["gamma", "delta"])],
					subCommands: [],
				},
				{
					name: "vary",
					flags: [],
					args: [choice("items", ["a", "b"], true)],
					subCommands: [],
				},
			],
		};
		const script = renderFish(spec, "mp", "1.0.0");

		expect(script.match(/^function __mp_path_at_arg$/gm)).toHaveLength(1);
		for (const [command, slot, expected] of [
			["two", "0", ["alpha", "beta"]],
			["two", "1", ["gamma", "delta"]],
			["vary", "*0", ["a", "b"]],
		] as const) {
			const gate = String.raw`-n '__mp_path_at_arg \'${command}\' \'${slot}\' \'\''`;
			const choices = script
				.split("\n")
				.filter((line) => line.includes(gate))
				.map((line) => line.match(/ -a '([^']+)'/)?.[1]);
			expect(choices, gate).toEqual(expected);
		}
	});

	it("offers and routes every doc-model spelling, including one-character aliases", async () => {
		const app = defineCommand("mycli")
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

const describeIfFish = (await isFishAvailable()) ? describe : describe.skip;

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
			["mycli dep ", ["prod"]],
			["mycli -- ", []],
			["mycli build --target ", ["browser", "bun", "node"]],
		] as const) {
			expect(await fishComplete(scriptPath, line), line).toEqual(expected);
		}
	});

	it("keeps nested rules on their routes when a script is sourced again in a different order", async () => {
		const spec = await nestedTools();
		const path = join(tmpDir, "reordered.fish");
		// Fish retains the previous rules when a later script redefines their helpers.
		await writeFile(
			path,
			renderFish(spec, "mycli", "1") +
				renderFish({ ...spec, subCommands: spec.subCommands.toReversed() }, "mycli", "2"),
		);
		expect(await fishComplete(path, "mycli a ")).toEqual(["b", "build", "check"]);
		expect(await fishComplete(path, "mycli tool_a ")).toEqual(["pull", "push"]);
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
							args: [choice("first", ["alpha", "beta"]), choice("second", ["gamma", "delta"])],
							subCommands: [],
						},
						{
							name: "local",
							flags: [valueFlag, quietFlag],
							args: [choice("target", ["here"])],
							subCommands: [],
						},
						{
							name: "shadow",
							flags: [
								valueFlag,
								quietFlag,
								{ name: "region", spellings: ["--region"], type: "boolean", takesValue: false },
							],
							args: [choice("target", ["there"])],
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
			expect(candidates, line).toEqual(expected);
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
				expect.soft(candidates, `${variant}: ${line}`).toEqual(expected);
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
				args: [{ name: "argv", type: "string", variadic: "passthrough" }],
				subCommands: [],
			},
			"mycli",
			"1.0.0",
		);
		expect(script).toContain(`-n '__mycli_path_at_arg \\'<0\\' \\'\\'' -l 'rm'`);
		expect(script).toContain(`-n '__mycli_path_at_arg \\'<0\\' \\'\\'' -l 'no-rm'`);
	});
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
				expect(candidates, line).toEqual(expected);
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
		const paths = script.split("\n").filter((line) => line.includes("__fish_complete_path"));
		expect(paths).toHaveLength(1);
		expect(paths[0]).toContain(
			String.raw`-n '__mycli_path_at_arg \'0\' \'\'' -a '(__fish_complete_path)'`,
		);
	});
});
