import { run, defineCommand, defineExtension } from "crustjs";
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

const app = defineCommand("app")
	.extend(help({ command: helpCommand }), requireLogin)
	.add(defineCommand("deploy").action(() => {}));

console.log((await run(app, ["help"], { args: { command: ["deploy"] } })).status); // => "completed"
console.log((await run(app, ["deploy"])).status); // => "failed"
