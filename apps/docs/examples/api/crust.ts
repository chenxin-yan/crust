//#region define
import { run, at, Crust, defineCommand, defineContext, defineFlag } from "crustjs";

const verbose = defineFlag({ type: "boolean" });
const logging = defineContext("logging")
	.flags({ verbose })
	.setup(({ flags, stderr }) => ({
		debug(message: string) {
			if (flags.verbose) {
				stderr(message);
			}
		},
	}));
const auth = defineContext("auth").setup(() => ({ user: "Ada" }));

// Inert until added; `.use()` declares the Contexts this command needs.
const deploy = defineCommand("deploy", { description: "Deploy an application" }, (command) =>
	command
		.use(logging, auth)
		.args({ name: "target", type: "string", required: true })
		.action(async ({ args, ctx, stdout }) => {
			(await ctx.logging).debug(`deploying ${args.target}`);
			stdout(`${(await ctx.auth).user} deployed ${args.target}`);
		}),
);
//#endregion

//#region root
import { help, version } from "crustjs/extensions";

const app = new Crust("my-cli", { description: "Deploy tool", version: "1.2.3" })
	.provide(logging(), auth()) // providers must precede the definitions that use them
	.add(deploy, deploy.as("ship"))
	.command("status", (command) => command.action(({ stdout }) => stdout("ok")))
	.extend(version(), help());
//#endregion

//#region run
const outcome = await run(app, ["deploy"], { args: { target: "prod" }, flags: { verbose: true } });
if (outcome.status === "failed") {
	throw outcome.error;
}
if (outcome.status === "completed") {
	console.log(outcome.stdout);
} // => Ada deployed prod
//#endregion

//#region at
const ship = at(app, ["ship"]);
const shipped = await ship.run({ args: { target: "staging" } });
console.log(shipped.status); // => completed
//#endregion

//#region execute
import { execute } from "crustjs";

const sync = new Crust("sync").action(async ({ signal, stdout }) => {
	const response = await fetch("https://example.com/export", { signal });
	stdout(await response.text());
});

await execute(sync); // Ctrl-C → exit code 130, nothing rendered
//#endregion

//#region artifact
import { readdirSync } from "node:fs";

import { artifactPath } from "crustjs";

const templates = readdirSync(artifactPath("templates"));
//#endregion

export { app, templates };
