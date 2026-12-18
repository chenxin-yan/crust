import { run, Crust, defineExtension } from "crustjs";
import { help, helpCommand } from "crustjs/extensions";

const signedIn = false;

const requireLogin = defineExtension("acme:require-login").preRun(({ command }) => {
	// [!code highlight:3]
	if (command.extension === help.id) {
		return;
	}
	if (!signedIn) {
		throw new Error("Not signed in");
	}
});

const app = new Crust("app")
	.extend(help({ command: helpCommand }), requireLogin)
	.command("deploy", (deploy) => deploy.action(() => {}));

console.log((await run(app, ["help"], { args: { command: ["deploy"] } })).status); // => "completed"
console.log((await run(app, ["deploy"])).status); // => "failed"
