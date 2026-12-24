import { execute, defineCommand, defineExtension } from "crustjs";
import { help } from "crustjs/extensions";

export const guidance = defineExtension("acme:guidance").sections(() => [
	{
		command: [], // [!code highlight]
		title: "Environment",
		body: "Set DEPLOY_TOKEN before running.",
	},
]);

const app = defineCommand("my-cli")
	.extend(guidance, help())
	.action(() => {});
await execute(app);
