//#region usage
import { execute, run, Crust, defineCommand } from "crustjs";
import { json, search } from "crustjs/extensions";

const app = new Crust("my-cli").extend(search(), json()).add(
	defineCommand("keys", { description: "Manage API keys" }, (cmd) =>
		cmd.add(
			defineCommand("rotate", { description: "Rotate an API key" }, (sub) => sub.action(() => {})),
			defineCommand("list", { description: "List API keys" }, (sub) => sub.action(() => {})),
		),
	),
	defineCommand("deploy", { description: "Deploy the app" }, (cmd) => cmd.action(() => {})),
);

await execute(app);
//#endregion

export async function matches() {
	//#region run
	const outcome = await run(app, ["search"], { args: { task: ["rotate", "key"] } });
	if (outcome.status === "completed") {
		console.log(outcome.result[0]?.command);
	} // my-cli keys rotate
	//#endregion
}
