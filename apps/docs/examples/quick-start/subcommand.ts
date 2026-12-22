import { defineCommand } from "crustjs";
import { help, version } from "crustjs/extensions";

import pkg from "../package.json" with { type: "json" };

export const app = defineCommand("my-cli", {
	description: pkg.description,
	version: pkg.version,
})
	.extend(version(), help())
	.args({
		name: "name",
		type: "string",
		description: "Your name",
		default: "world",
	})
	.flags({
		greet: {
			type: "string",
			description: "Greeting to use",
			default: "Hello",
			short: "g",
		},
	})
	.action(({ args, flags, stdout }) => {
		stdout(`${flags.greet}, ${args.name}!`);
	})
	// [!code ++:5]
	.add(
		defineCommand("build")
			.flags({ minify: { type: "boolean", description: "Minify output" } })
			.action(({ flags, stdout }) => stdout(`minify: ${flags.minify ?? false}`)),
	);
