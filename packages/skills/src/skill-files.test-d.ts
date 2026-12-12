import { run, Crust, defineCommand } from "@crustjs/core";
import type { Extension, NoKeys } from "@crustjs/core";

import { skillFiles } from "./skill-files.ts";

type Expect<T extends true> = T;
type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Compile-time regression checks; intentionally never invoked.
// skillFiles() contributes no commands, so the host's command tree stays closed
function _typecheckContributesNoCommands() {
	const deploy = defineCommand("deploy", (command) =>
		command.flags({ force: { type: "boolean" } }).action(() => {}),
	);
	const app = new Crust("cli").add(deploy).extend(skillFiles({ generated: false, extras: ["x"] }));

	void run(app, ["deploy"], { flags: { force: true } });
	// @ts-expect-error -- no `skills` command is added
	void run(app, ["skills"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void run(app, ["deploy"], { flags: { forse: true } });

	type Commands =
		ReturnType<typeof skillFiles> extends Extension<NoKeys, [], NoKeys, infer C> ? C : never;
	type _none = Expect<Equal<Commands, []>>;

	// @ts-expect-error -- the options of the command and of link repair belong to `skills()`
	skillFiles({ command: "agents" });
	// @ts-expect-error -- as above
	skillFiles({ autoUpdate: false });
}
