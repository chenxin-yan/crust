import { execute, defineCommand } from "crustjs";
import { jsonInput } from "crustjs/extensions";

const app = defineCommand("my-cli")
	.extend(jsonInput())
	.add(
		defineCommand("deploy")
			.args({ name: "target", type: "string", required: true })
			.flags({ region: { type: "string", default: "us" } })
			.action(({ args, flags, stdout }) => {
				stdout(`Deploying ${args.target} to ${flags.region}`);
			}),
	);

await execute(app);
