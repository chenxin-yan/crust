import { run, Crust } from "../index.ts";
import { help, helpWithCommand } from "./help.ts";

async function _helpCommandIsTypedOnlyWhenAdded() {
	await run(new Crust("app").extend(helpWithCommand()), ["help"], {
		args: { command: ["db"] },
	});
	// @ts-expect-error help() adds no `help` command.
	await run(new Crust("app").extend(help()), ["help"]);
}
