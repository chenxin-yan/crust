import { Crust, defineCommand } from "@crustjs/core";
import type { Extension, NoKeys } from "@crustjs/core";

import { skills } from "./extension.ts";

function host() {
	const deploy = defineCommand("deploy", (command) =>
		command.flags({ force: { type: "boolean" } }).action(() => {}),
	);
	return new Crust("cli").add(deploy);
}

type Expect<T extends true> = T;
type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Compile-time regression checks; intentionally never invoked.
// the default `skills` command keeps the host's command tree closed
function _typecheckDefaultNameKeepsHostTreeClosed() {
	const app = host().extend(skills({}));

	void app.run(["deploy"], { flags: { force: true } });
	void app.run(["skills"]);
	void app.run(["skills", "install"], { flags: { scope: "project", all: true } });
	// @ts-expect-error -- the group itself takes no flags: `install` is the command that installs
	void app.run(["skills"], { flags: { all: true } });
	void app.run(["skills", "uninstall"], { flags: { all: true } });
	void app.run(["skills", "install"], { flags: { agent: ["claude-code"], skill: ["demo"] } });
	void app.run(["skills", "uninstall"], { flags: { skill: ["demo"] } });
	// @ts-expect-error -- `uninstall` declares no `--agent`
	void app.run(["skills", "uninstall"], { flags: { agent: ["claude-code"] } });
	void app.run(["skills", "repair"], { flags: { scope: "global" } });
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void app.run(["deplyo"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void app.run(["deploy"], { flags: { forse: true } });
	// @ts-expect-error -- the contributed command keeps its scope choices
	void app.run(["skills", "install"], { flags: { scope: "user" } });
	// @ts-expect-error -- `repair` declares no `--all`
	void app.run(["skills", "repair"], { flags: { all: true } });
}

// a literal `command` option renames the contributed command without opening the tree
function _typecheckLiteralNameKeepsHostTreeClosed() {
	const app = host().extend(skills({ command: "agents" }));

	void app.run(["agents", "install"], { flags: { all: true } });
	// @ts-expect-error -- the default name is replaced, not kept beside the new one
	void app.run(["skills"]);
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void app.run(["deplyo"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void app.run(["deploy"], { flags: { forse: true } });
}

// a dynamic `command` name cannot be known statically, so the tree stays open
function _typecheckDynamicNameOpensTree(command: string) {
	const app = host().extend(skills({ command }));

	void app.run([command]);
	void app.run(["deploy"], { flags: { force: true } });

	// The open command list: omitted `Commands` is `ReadonlyArray<AnyCommandDefinition>`.
	const open = skills({ command });
	type _exact = Expect<Equal<typeof open, Extension<NoKeys, [], NoKeys>>>;
}

// the name stays `skills` unless a `command` is guaranteed present
function _typecheckOmittedNameKeepsDefault(options: { command?: "agents" }) {
	const app = host().extend(skills({ command: undefined }));
	void app.run(["skills", "repair"]);
	// @ts-expect-error -- an explicit name argument cannot rename the runtime default
	skills<"agents">({});
	// An optional literal may be absent at runtime, so the tree stays open.
	void host().extend(skills(options)).run(["skills"]);
}
