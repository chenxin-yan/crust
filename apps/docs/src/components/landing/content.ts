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
		title: "Typed inputs, end to end",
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
		title: "Validate with any Standard Schema",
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
		key: "contexts",
		tab: "Contexts",
		title: "Inject dependencies; clean up even on failure",
		code: "contexts",
		file: "work.ts",
		lang: "TypeScript",
		output: [
			run("work.ts", "query"),
			out("db opened"),
			out("select 1: ok"),
			out("db closed"),
			out(""),
			run("work.ts", "fail"),
			out("db opened"),
			err("Error: query failed"),
			out("db closed"),
		],
	},
	{
		key: "extension",
		tab: "Extensions",
		title: "Add flags and hooks with your own extension",
		code: "extension",
		file: "deploy.ts",
		lang: "TypeScript",
		output: [
			run("deploy.ts"),
			out("deployed"),
			out(""),
			run("deploy.ts", "--preview"),
			out("nothing changed"),
		],
	},
	{
		key: "config",
		tab: "Config",
		title: "Define settings once for files, flags, and config commands",
		code: "config",
		file: "config.ts",
		lang: "TypeScript",
		output: [
			run("config.ts", "config set region eu"),
			out("Saved region in ~/.config/acme/config.json"),
			out(""),
			run("config.ts", "deploy"),
			out("deploying to eu"),
			out(""),
			run("config.ts", "deploy --region us"),
			out("deploying to us"),
		],
	},
	{
		key: "openapi",
		tab: "OpenAPI",
		title: "Turn a pinned OpenAPI spec into typed CLI commands",
		code: "openapi",
		file: "api.ts",
		lang: "TypeScript",
		output: [
			cmd("acme users get usr_42 --json"),
			out('{"id":"usr_42","name":"Ada"}'),
			out(""),
			cmd("acme api preview users get -- usr_42"),
			out("{"),
			out('  "method": "GET",'),
			out('  "url": "https://api.acme.example/users/usr_42",'),
			out('  "headers": {},'),
			out('  "bodyKind": "none",'),
			out('  "body": null'),
			out("}"),
		],
	},
	{
		key: "auth",
		tab: "Auth",
		title: "Browser and device-code OAuth with encrypted token storage",
		code: "auth",
		file: "auth.ts",
		lang: "TypeScript",
		output: [
			cmd("acme login"),
			err("Sign in at: https://login.acme.example/authorize"),
			out(""),
			cmd("acme status"),
			out("Signed in (login)"),
			out(""),
			cmd("ACME_TOKEN=tok_live acme status"),
			out("Signed in (env)"),
		],
	},
	{
		key: "testing",
		tab: "Testing",
		title: "Test in-process, assert on the result",
		code: "testing",
		file: "cli.test.ts",
		lang: "TypeScript",
		output: [run("cli.test.ts"), out("2"), out('Error: Unknown command "unknown".')],
	},
	{
		key: "json",
		tab: "JSON & Schema",
		title: "Discover commands, inspect inputs and get JSON results",
		code: "json",
		file: "agent.ts",
		lang: "TypeScript",
		output: [
			run("agent.ts", "--llms | grep '^## '"),
			out("## `my-cli <command> [options]`"),
			out("## `my-cli deploy <env> [options]`"),
			out("## `my-cli schema [path...] [options]`"),
			out("## `my-cli search <task...> [options]`"),
			out(""),
			run("agent.ts", "search deploy"),
			out("my-cli deploy"),
			out(""),
			run("agent.ts", "deploy prod --json"),
			out('{"env":"prod","status":"live"}'),
			out(""),
			run("agent.ts", "deploy --json"),
			err(String.raw`{"code":"VALIDATION","message":"Missing required argument \"<env>\""}`),
			out(""),
			run("agent.ts", "schema deploy"),
			out('{"input":{"type":"object","properties":{"env":{"type":"string"}},"required":["env"]}}'),
		],
	},
	{
		key: "mcp",
		tab: "MCP",
		title: "Expose your CLI commands as MCP tools",
		code: "mcp",
		file: "mcp.ts",
		lang: "TypeScript",
		output: [
			cmd("my-cli mcp config"),
			out("{"),
			out('  "mcpServers": {'),
			out('    "my-cli": {'),
			out('      "type": "stdio",'),
			out('      "command": "/usr/local/bin/my-cli",'),
			out('      "args": ['),
			out('        "mcp"'),
			out("      ]"),
			out("    }"),
			out("  }"),
			out("}"),
			err("Or run: claude mcp add my-cli -- /usr/local/bin/my-cli mcp"),
		],
	},
	{
		key: "build",
		tab: "Build",
		title: "Build once; ship binaries and an npm package",
		code: "build",
		file: "package.json",
		lang: "JSON",
		output: [
			cmd("crust build --target bun-linux-x64"),
			out("…"),
			out("Commands · my-cli"),
			out("┌ deploy       src/cli.ts"),
			out("└ skills       crust:skills"),
			out("  ├ install"),
			out("  ├ uninstall"),
			out("  └ repair"),
			out(""),
			out("Generated · my-cli"),
			out("─ crust:skills  7 files"),
			out("…"),
		],
	},
	{
		key: "help-and-skills",
		tab: "Help & Skills",
		title: "Help for humans, generated skills for agents",
		code: "app",
		file: "src/cli.ts",
		lang: "TypeScript",
		output: [
			cmd("tree --noreport .crust/artifacts/skills/my-cli"),
			out(".crust/artifacts/skills/my-cli"),
			out("├── commands"),
			out("│   ├── deploy.md"),
			out("│   ├── my-cli.md"),
			out("│   ├── skills"),
			out("│   │   ├── install.md"),
			out("│   │   ├── repair.md"),
			out("│   │   └── uninstall.md"),
			out("│   └── skills.md"),
			out("└── SKILL.md"),
			out(""),
			run("src/cli.ts", "--help"),
			out("my-cli - Manage deployments"),
			out(""),
			out("Usage:"),
			out("  my-cli <command> [options]"),
			out(""),
			out("Commands:"),
			out("  deploy     Deploy the app"),
			out("  skills     Manage agent skill installations"),
			out(""),
			out("Global options:"),
			out("  -h, --help                   Show help"),
			out(""),
			out("Agent skills:"),
			out("  my-cli — Manage deployments"),
			out("    Source: .crust/root/skills/my-cli"),
		],
	},
];
