//#region usage
import { execute, defineCommand } from "crustjs";
import { json, search } from "crustjs/extensions";

const app = defineCommand("my-cli")
	.extend(search(), json())
	.add(
		defineCommand("keys", { description: "Manage API keys" }).add(
			defineCommand("rotate", { description: "Rotate an API key" }).action(() => {}),
			defineCommand("list", { description: "List API keys" }).action(() => {}),
		),
		defineCommand("deploy", { description: "Deploy the app" }).action(() => {}),
	);

await execute(app);
//#endregion

//#region run
import { run } from "crustjs";

export async function matches() {
	const outcome = await run(app, ["search"], { args: { task: ["rotate", "key"] } });
	if (outcome.status === "completed") {
		console.log(outcome.result[0]?.command); // my-cli keys rotate
	}
}
//#endregion
