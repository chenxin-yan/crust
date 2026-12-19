//#region execute
import { Crust } from "crustjs";
import { captureExecute } from "crustjs/testing";

const cli = new Crust("my-cli").command("hello", (cmd) =>
	cmd.action(({ stdout }) => stdout("Hello")),
);

const captured = await captureExecute(cli, ["unknown"]);
console.log(captured.exitCode); // 2
console.log(JSON.stringify(captured.stderr)); // "Error: Unknown command \"unknown\".\n"
//#endregion

import { input } from "@crustjs/prompts";
import { run } from "crustjs";
import { withEnv } from "crustjs/testing";
import { runInteractive } from "crustjs/testing/interactive";

const app = new Crust("my-cli")
	.command("greet", (command) =>
		command.action(async ({ stdout }) => {
			const name = await input({ message: "Name?" });
			stdout(`Hello, ${name}`);
		}),
	)
	.command("whoami", (command) =>
		command
			.flags({ token: { type: "string", env: "MY_CLI_TOKEN" } })
			.action(({ flags }) => flags.token),
	);

//#region env
// Nothing from the shell: no MY_CLI_TOKEN, HOME, or XDG_CONFIG_HOME.
await captureExecute(app, ["whoami"], { env: {} });
// The shell's variables with one changed and one removed, run from a fixture folder.
await captureExecute(app, ["whoami"], {
	env: { ...process.env, MY_CLI_TOKEN: "test-token", NO_COLOR: undefined },
	cwd: "fixtures/project",
});
//#endregion

//#region with-env
const outcome = await withEnv({ MY_CLI_TOKEN: "test-token" }, () => run(app, ["whoami"]));
if (outcome.status === "completed") {
	console.log(outcome.result);
} // test-token
//#endregion

//#region interactive
const session = runInteractive(app, ["greet"]);
await session.waitFor(/Name/);
session.type("Ada");
session.keys("return");
const { stdout, exitCode } = await session.done;
console.log(session.screen()); // ✓ Name? Ada
console.log(JSON.stringify(stdout), exitCode); // "Hello, Ada\n" 0
//#endregion
