import { run, Crust, defineCommand } from "../index.ts";
import type { Extension, NoKeys } from "../index.ts";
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
	const app = host().extend(skills());

	void run(app, ["deploy"], { flags: { force: true } });
	void run(app, ["skills"]);
	void run(app, ["skills", "install"], { flags: { scope: "project", all: true } });
	// @ts-expect-error -- the group itself takes no flags: `install` is the command that installs
	void run(app, ["skills"], { flags: { all: true } });
	void run(app, ["skills", "uninstall"], { flags: { all: true } });
	void run(app, ["skills", "install"], { flags: { agent: ["claude-code"], skill: ["demo"] } });
	void run(app, ["skills", "uninstall"], { flags: { skill: ["demo"] } });
	// @ts-expect-error -- `uninstall` declares no `--agent`
	void run(app, ["skills", "uninstall"], { flags: { agent: ["claude-code"] } });
	void run(app, ["skills", "repair"], { flags: { scope: "global" } });
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void run(app, ["deplyo"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void run(app, ["deploy"], { flags: { forse: true } });
	// @ts-expect-error -- the contributed command keeps its scope choices
	void run(app, ["skills", "install"], { flags: { scope: "user" } });
	// @ts-expect-error -- `repair` declares no `--all`
	void run(app, ["skills", "repair"], { flags: { all: true } });
}

// a literal `commandName` option renames the contributed command without opening the tree
function _typecheckLiteralNameKeepsHostTreeClosed() {
	const app = host().extend(skills({ commandName: "agents" }));

	void run(app, ["agents", "install"], { flags: { all: true } });
	// @ts-expect-error -- the default name is replaced, not kept beside the new one
	void run(app, ["skills"]);
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void run(app, ["deplyo"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void run(app, ["deploy"], { flags: { forse: true } });
}

// a dynamic `commandName` cannot be known statically, so the tree stays open
function _typecheckDynamicNameOpensTree(commandName: string) {
	const app = host().extend(skills({ commandName }));

	void run(app, [commandName]);
	void run(app, ["deploy"], { flags: { force: true } });

	// The open command list: omitted `Commands` is `ReadonlyArray<AnyCommandDefinition>`.
	const open = skills({ commandName });
	type _exact = Expect<Equal<typeof open, Extension<NoKeys, [], NoKeys>>>;
}

// the name stays `skills` unless a `commandName` is guaranteed present
function _typecheckOmittedNameKeepsDefault(options: { commandName?: "agents" }) {
	const app = host().extend(skills({ commandName: undefined }));
	void run(app, ["skills", "repair"]);
	// @ts-expect-error -- an explicit name argument cannot rename the runtime default
	skills<"agents">({});
	// An optional literal may be absent at runtime, so the tree stays open.
	void run(host().extend(skills(options)), ["skills"]);
}
