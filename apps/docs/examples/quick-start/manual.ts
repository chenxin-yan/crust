import { execute, defineCommand } from "crustjs";
import { help } from "crustjs/extensions";

const app = defineCommand("my-cli")
	.extend(help())
	.args({ name: "name", type: "string", default: "world" })
	.action(({ args, stdout }) => {
		stdout(`Hello, ${args.name}!`);
	});

await execute(app);
