import { defineCommand, execute } from "crustjs";
import { json } from "crustjs/extensions";

const greet = defineCommand("greet")
	.extend(json())
	.args({ name: "name", type: "string", default: "world" })
	.action(({ args }) => ({
		message: `Hello, ${args.name}!`,
	}))
	.print(({ message }) => message);

await execute(greet);
