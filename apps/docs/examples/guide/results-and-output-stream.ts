import { defineCommand, execute } from "crustjs";
import { json } from "crustjs/extensions";

const app = defineCommand("check")
	.extend(json())
	.args({ name: "target", type: "string", required: true })
	//#region action
	.action(async function* ({ args, stderr }) {
		stderr(`Checking ${args.target}...`);
		yield { step: "connect" };
		return { target: args.target, ok: true };
	})
	//#endregion
	.print(({ target, ok }) => `${target}: ${ok ? "ok" : "failed"}`);

await execute(app);
