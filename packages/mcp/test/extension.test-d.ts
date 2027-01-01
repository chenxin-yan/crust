import { run, defineCommand } from "crustjs";
import type { CommandShapeAt, RunInput } from "crustjs";

import { mcp } from "../src/extension.ts";

type Expect<T extends true> = T;
type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Compile-time regression checks; intentionally never invoked.
// installing the Extension keeps the host's command tree precise
function _typecheckKeepsHostCommandTreePrecise() {
	const deploy = defineCommand("deploy")
		.args({ name: "target", type: "string", required: true })
		.flags({ "dry-run": { type: "boolean" } })
		.action(({ args }) => ({ target: args.target }));
	const app = defineCommand("cli").add(deploy).extend(mcp());
	// @ts-expect-error -- install MCP on the entry command, not a reusable subtree
	defineCommand("host").add(app);
	type Shape = (typeof app)["_types"]["shape"];

	type DeployInput = RunInput<CommandShapeAt<Shape, readonly ["deploy"]>>;
	type _deployArgs = Expect<Equal<DeployInput["args"], { target: string }>>;
	type _deployFlags = Expect<
		Equal<NonNullable<DeployInput["flags"]>, { "dry-run"?: boolean | undefined }>
	>;
	type _deployResult = Expect<
		Equal<CommandShapeAt<Shape, readonly ["deploy"]>["result"], { target: string }>
	>;

	// The contributed commands are typed too.
	type ConfigInput = RunInput<CommandShapeAt<Shape, readonly ["mcp", "config"]>>;
	type _configFlags = Expect<
		Equal<
			NonNullable<ConfigInput["flags"]>,
			{ client?: "claude" | "cursor" | "vscode" | undefined }
		>
	>;
	type _mcpResult = Expect<Equal<CommandShapeAt<Shape, readonly ["mcp"]>["result"], void>>;

	void run(app, ["deploy"], { args: { target: "prod" } });
	void run(app, ["mcp", "config"], { flags: { client: "vscode" } });
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void run(app, ["nonexistent"]);
	// @ts-expect-error -- unknown flags stay rejected
	void run(app, ["mcp", "config"], { flags: { other: true } });
}

function _typecheckCommandName(dynamic: string, optional: { commandName?: "serve-mcp" }) {
	const app = defineCommand("cli").extend(mcp({ commandName: "serve-mcp" }));
	type Shape = (typeof app)["_types"]["shape"];
	type _onlyRenamed = Expect<Equal<keyof Shape["children"], "serve-mcp">>;
	type _configResult = Expect<
		Equal<CommandShapeAt<Shape, readonly ["serve-mcp", "config"]>["result"], string>
	>;
	void run(app, ["serve-mcp"]);
	void run(app, ["serve-mcp", "config"], { flags: { client: "cursor" } });

	const defaulted = defineCommand("cli").extend(mcp({ include: [] }));
	type _default = Expect<Equal<keyof (typeof defaulted)["_types"]["shape"]["children"], "mcp">>;
	void run(defineCommand("cli").extend(mcp({ commandName: dynamic })), ["anything"]);
	void run(defineCommand("cli").extend(mcp(optional)), ["anything"]);
}

// `mcp` on command metadata takes `false` or the MCP specification's annotation names.
function _typecheckMcpKey() {
	defineCommand("status", { mcp: { readOnlyHint: true, title: "Status" } }).action(() => {});
	const login = defineCommand("login", { mcp: false }).action(() => {});
	// @ts-expect-error -- imported metadata needs an owner at entry
	void run(login, []);
	void run(defineCommand("app").extend(mcp()).add(login), ["login"]);
	// The root takes it as every other command does.
	defineCommand("cli", { description: "CLI", mcp: false }).extend(mcp());
	defineCommand("cli", { mcp: { readOnlyHint: true } }).extend(mcp());
	// @ts-expect-error -- the root's value is typed the same way
	defineCommand("cli", { mcp: true });
	// @ts-expect-error -- `true` is not a value: a command is a tool unless it says `false`
	defineCommand("on", { mcp: true }).action(() => {});
	// @ts-expect-error -- hints use the specification's names
	defineCommand("reset", { mcp: { destructive: true } }).action(() => {});
}
