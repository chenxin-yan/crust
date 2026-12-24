import { run, defineCommand } from "../../src/index.ts";
import type { Extension, NoKeys } from "../../src/index.ts";
import { skillFiles } from "../../src/skills/skill-files.ts";
import type { Equal, Expect } from "../support/helpers.ts";

// skillFiles() contributes no commands, so the host's command tree stays closed
function _typecheckContributesNoCommands() {
	const deploy = defineCommand("deploy")
		.flags({ force: { type: "boolean" } })
		.action(() => {});
	const app = defineCommand("cli")
		.add(deploy)
		.extend(skillFiles({ generated: false, extras: ["x"] }));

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
