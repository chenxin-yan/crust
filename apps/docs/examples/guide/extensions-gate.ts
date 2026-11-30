import { Crust, defineExtension } from "@crustjs/core";
import { help } from "@crustjs/extensions";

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
	.extend(help({ command: true }), requireLogin)
	.command("deploy", (deploy) => deploy.action(() => {}));

console.log((await app.run(["help"], { args: { command: ["deploy"] } })).status); // => "completed"
console.log((await app.run(["deploy"])).status); // => "failed"
