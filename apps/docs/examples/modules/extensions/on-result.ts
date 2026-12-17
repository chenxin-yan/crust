import { Crust, execute } from "crustjs";
import { json, onResult } from "crustjs/extensions";

const changes = onResult((result, { exitCode }) => {
	if (result !== "changed") {
		return undefined;
	}
	exitCode(1);
	return () => "Changes detected";
});

const app = new Crust("check")
	.extend(changes, json())
	.command("format", (cmd) => cmd.action(() => "changed"))
	.command("lint", (cmd) => cmd.action(() => "clean"));

await execute(app);
