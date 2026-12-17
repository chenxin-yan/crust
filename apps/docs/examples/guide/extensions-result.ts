import { Crust, defineExtension, execute } from "crustjs";
import { json } from "crustjs/extensions";

const changes = defineExtension("app:changes").onResult((result) => {
	if (result !== "changed") {
		return undefined;
	}
	return { exitCode: 1, print: () => "Changes detected" };
});

const text = defineExtension("app:text").onResult((result) => {
	if (typeof result !== "string") {
		return undefined;
	}
	return { print: () => result };
});

const app = new Crust("check")
	.extend(changes, text, json())
	.command("format", (cmd) => cmd.action(() => "changed"))
	.command("lint", (cmd) => cmd.action(() => "clean"));

await execute(app);
