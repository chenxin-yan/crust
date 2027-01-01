import { defineCommand } from "crustjs";
import { json } from "crustjs/extensions";

export const app = defineCommand("my-cli")
	.extend(json())
	//#region add
	.add(
		defineCommand("build")
			.flags({ minify: { type: "boolean", description: "Minify output" } })
			.action(({ flags }) => ({ minify: flags.minify ?? false }))
			.print(({ minify }) => `minify: ${minify}`),
	)
	//#endregion
	.args({ name: "name", type: "string", default: "world" })
	.flags({ greet: { type: "string", default: "Hello", short: "g" } })
	//#region greeting
	.action(({ args, flags }) => ({ name: args.name, greeting: flags.greet }))
	.print(({ name, greeting }) => `${greeting}, ${name}!`);
//#endregion
