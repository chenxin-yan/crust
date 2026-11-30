import { Crust, defineCommand } from "@crustjs/core";
import type { CommandShapeAt, RunInput } from "@crustjs/core";

import { mcp } from "./extension.ts";

type Expect<T extends true> = T;
type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Compile-time regression checks; intentionally never invoked.
// installing the Extension keeps the host's command tree precise
function _typecheckKeepsHostCommandTreePrecise() {
	const deploy = defineCommand("deploy", (command) =>
		command
			.args({ name: "target", type: "string", required: true })
			.flags({ "dry-run": { type: "boolean" } })
			.action(({ args }) => ({ target: args.target })),
	);
	const app = new Crust("cli").add(deploy).extend(mcp());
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

	void app.run(["deploy"], { args: { target: "prod" } });
	void app.run(["mcp", "config"], { flags: { client: "vscode" } });
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void app.run(["nonexistent"]);
	// @ts-expect-error -- unknown flags stay rejected
	void app.run(["mcp", "config"], { flags: { other: true } });
}

// `mcp` on command metadata takes `false` or the MCP specification's annotation names.
function _typecheckMcpKey() {
	defineCommand("status", { mcp: { readOnlyHint: true, title: "Status" } }, (c) =>
		c.action(() => {}),
	);
	defineCommand("login", { mcp: false }, (c) => c.action(() => {}));
	// The root takes it as every other command does.
	new Crust("cli", { description: "CLI", mcp: false }).extend(mcp());
	new Crust("cli", { mcp: { readOnlyHint: true } }).extend(mcp());
	// @ts-expect-error -- the root's value is typed the same way
	new Crust("cli", { mcp: true });
	// @ts-expect-error -- `true` is not a value: a command is a tool unless it says `false`
	defineCommand("on", { mcp: true }, (c) => c.action(() => {}));
	// @ts-expect-error -- hints use the specification's names
	defineCommand("reset", { mcp: { destructive: true } }, (c) => c.action(() => {}));
	// @ts-expect-error -- `app` is gone: the Extension serves the tree it runs in
	mcp({ app: () => new Crust("cli") });
}
