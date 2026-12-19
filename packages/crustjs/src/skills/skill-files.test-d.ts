import type { Equal, Expect } from "../../tests/helpers.ts";
import { run, Crust, defineCommand } from "../index.ts";
import type { Extension, NoKeys } from "../index.ts";
import { skillFiles } from "./skill-files.ts";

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
	skillFiles({ commandName: "agents" });
	// @ts-expect-error -- as above
	skillFiles({ autoUpdate: false });
}
