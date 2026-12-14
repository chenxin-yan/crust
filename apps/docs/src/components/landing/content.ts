import type { SnippetKey } from "./snippets";

/**
 * One terminal line. `run` is a prompt that runs a file with the selected runtime,
 * `cmd` a prompt as written, `err` stderr.
 */
export type Line =
	| { kind: "run"; file: string; args: string }
	| { kind: "cmd" | "out" | "err"; text: string };

const run = (file: string, args = ""): Line => ({ kind: "run", file, args });
const cmd = (text: string): Line => ({ kind: "cmd", text });
const out = (text: string): Line => ({ kind: "out", text });
const err = (text: string): Line => ({ kind: "err", text });

export type Runtime = { key: string; label: string; run: (file: string) => string };

// Each runtime executes the TypeScript source directly; the output is identical.
export const RUNTIMES: ReadonlyArray<Runtime> = [
	{ key: "bun", label: "Bun", run: (file) => `bun run ${file}` },
	{ key: "node", label: "Node.js", run: (file) => `node ${file}` },
];

export type Feature = {
	key: string;
	tab: string;
	title: string;
	/** Snippet shown in the code panel while this tab is active, and its header slots. */
	code: SnippetKey;
	file: string;
	lang: string;
	output: ReadonlyArray<Line>;
};

export const FEATURES: ReadonlyArray<Feature> = [
	{
		key: "typed",
		tab: "Typed inputs",
		title: "Infer argument and flag types from their definitions",
		code: "typed",
		file: "convert.ts",
		lang: "TypeScript",
		output: [
			run("convert.ts", "report.md"),
			out("Converting report.md as html"),
			out(""),
			run("convert.ts", "report.md --to pdf"),
			out("Converting report.md as pdf"),
		],
	},
	{
		key: "schema",
		tab: "Validation",
		title: "Check inputs before the action runs",
		code: "schema",
		file: "serve.ts",
		lang: "TypeScript",
		output: [
			run("serve.ts"),
			out("listening on port 3000"),
			out(""),
			run("serve.ts", "70000"),
			err("Error: Invalid input:"),
			err("  - args.port: Too big: expected number to be <=65535"),
		],
	},
	{
		key: "json",
		tab: "JSON & Schema",
		title: "Let agents inspect inputs and read results",
		code: "json",
		file: "cli.ts",
		lang: "TypeScript",
		output: [
			run("cli.ts", "schema deploy | jq -c .input.required"),
			out('["env"]'),
			out(""),
			run("cli.ts", "deploy prod --json"),
			out('{"env":"prod","status":"live"}'),
		],
	},
	{
		key: "contexts",
		tab: "Contexts",
		title: "Open resources on demand and clean up automatically",
		code: "contexts",
		file: "query.ts",
		lang: "TypeScript",
		output: [run("query.ts"), out("db opened"), out("select 1: ok"), out("db closed")],
	},
	{
		key: "help-and-skills",
		tab: "Help & Skills",
		title: "Generate help and agent skills from the same commands",
		code: "app",
		file: "src/cli.ts",
		lang: "TypeScript",
		output: [
			run("src/cli.ts", "--help"),
			out("my-cli - Manage deployments"),
			out(""),
			out("Usage:"),
			out("  my-cli <command> [options]"),
			out(""),
			out("Commands:"),
			out("  deploy     Deploy the app"),
			out("  skills     Manage agent skill installations"),
			out("…"),
		],
	},
	{
		key: "build",
		tab: "Build",
		title: "Package a standalone binary and its agent skill",
		code: "build",
		file: "package.json",
		lang: "JSON",
		output: [
			cmd("crust build"),
			out("…"),
			out("Generated · my-cli"),
			out("─ crust:skills  7 files"),
			out("…"),
			cmd(".crust/linux-x64/bin/my-cli-bun-linux-x64 deploy"),
			out("Deployed"),
		],
	},
];
