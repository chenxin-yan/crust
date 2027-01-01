import { help, helpCommand } from "../../src/extensions/index.ts";
import { run, defineCommand } from "../../src/index.ts";
import type { NamedRootExtension } from "../../src/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

async function _helpCommandIsTypedOnlyWhenAdded() {
	// @ts-expect-error -- helpCommand() is a separate Extension, not an option.
	help({ command: helpCommand });
	// @ts-expect-error -- help() adds no `help` command.
	await run(defineCommand("app").extend(help()), ["help"]);

	const app = defineCommand("app").extend(helpCommand());
	const outcome = await run(app, ["help"], { args: { command: ["db"] } });
	if (outcome.status === "completed") {
		type _Result = Expect<Equal<typeof outcome.result, string | undefined>>;
	}
	const renamed = defineCommand("app").extend(help(), helpCommand({ commandName: "docs" }));
	await run(renamed, ["docs"], { args: { command: ["db", "migrate"] } });
	// @ts-expect-error -- the default command name is gone after renaming.
	await run(renamed, ["help"]);
}

function _helpCommandName(commandName: string, options: { commandName?: "docs" }) {
	const defaultName = helpCommand();
	const absent = helpCommand({ commandName: undefined });
	type _DefaultName = Expect<Equal<typeof absent, typeof defaultName>>;

	// Neither a dynamic name nor an optional literal guarantees a specific command path.
	const dynamic = helpCommand({ commandName });
	const optional = helpCommand(options);
	type _Dynamic = Expect<Equal<typeof dynamic, NamedRootExtension<typeof helpCommand.id>>>;
	type _Optional = Expect<Equal<typeof optional, typeof dynamic>>;
	void run(defineCommand("app").extend(optional), ["anything"]);
}
