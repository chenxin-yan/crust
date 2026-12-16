import { configCommand } from "../config/index.ts";
import { run, Crust } from "../index.ts";
import { help, helpCommand } from "./help.ts";

async function _helpCommandIsTypedOnlyWhenAdded() {
	// @ts-expect-error -- Config's command needs settings, not Help options.
	help({ command: configCommand });
	// @ts-expect-error -- the command implementation must be imported.
	help({ command: true });
	await run(new Crust("app").extend(help({ command: helpCommand })), ["help"], {
		args: { command: ["db"] },
	});
	// @ts-expect-error help() adds no `help` command.
	await run(new Crust("app").extend(help()), ["help"]);
}
