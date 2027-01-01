import { defineCommand, execute } from "crustjs";
import { json } from "crustjs/extensions";

const app = defineCommand("check")
	.extend(json())
	.args({ name: "target", type: "string", required: true })
	.action(({ args, stderr }) => {
		stderr(`Checking ${args.target}...`);
		return { target: args.target, ok: true };
	})
	.print(({ target, ok }) => `${target}: ${ok ? "ok" : "failed"}`);

await execute(app);
