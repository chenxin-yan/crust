import { execute, defineCommand } from "crustjs";
import { prompts } from "crustjs/extensions/prompts";

const deploy = defineCommand("deploy")
	.args({ name: "service", type: "string", required: true, prompt: "Service" })
	.flags({
		region: { type: "string", choices: ["us", "eu"], required: true, prompt: "Region" },
		replicas: { type: "number", default: 1, prompt: "Replicas" },
		canary: { type: "boolean", prompt: "Canary release?" },
	})
	.action(({ args, flags, stdout }) => {
		stdout(
			`${args.service} → ${flags.region}, ${flags.replicas} replicas, canary: ${flags.canary}`,
		);
	});

const app = defineCommand("my-cli").extend(prompts()).add(deploy);

await execute(app);
