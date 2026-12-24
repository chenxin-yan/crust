import { configCommand } from "../../src/config/index.ts";
import { help, helpCommand } from "../../src/extensions/help.ts";
import { run, defineCommand } from "../../src/index.ts";

async function _helpCommandIsTypedOnlyWhenAdded() {
	// @ts-expect-error -- Config's command needs settings, not Help options.
	help({ command: configCommand });
	// @ts-expect-error -- the command implementation must be imported.
	help({ command: true });
	await run(defineCommand("app").extend(help({ command: helpCommand })), ["help"], {
		args: { command: ["db"] },
	});
	// @ts-expect-error help() adds no `help` command.
	await run(defineCommand("app").extend(help()), ["help"]);
}
