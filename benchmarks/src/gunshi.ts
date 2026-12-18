import { cli, define } from "gunshi";

import { add, greet, init } from "./actions.ts";

const greetCommand = define({
	name: "greet",
	description: "Greet someone",
	args: {
		name: { type: "positional", description: "Who to greet" },
		greeting: { type: "string", short: "g", description: "Greeting to use", default: "Hello" },
		times: { type: "number", short: "t", description: "Times to repeat", default: 1 },
		shout: { type: "boolean", short: "s", description: "Upper-case the greeting" },
	},
	run: (ctx) => {
		const { name, greeting, times, shout } = ctx.values;
		console.log(greet(name, greeting, times, shout ?? false));
	},
});

const addCommand = define({
	name: "add",
	description: "Add two numbers",
	args: {
		a: { type: "positional", description: "First number" },
		b: { type: "positional", description: "Second number" },
	},
	run: (ctx) => {
		console.log(add(Number(ctx.values.a), Number(ctx.values.b)));
	},
});

const initCommand = define({
	name: "init",
	description: "Create a project",
	args: {
		dir: { type: "positional", description: "Target directory", required: false },
		template: { type: "string", description: "Template to use", default: "default" },
		force: { type: "boolean", short: "f", description: "Overwrite existing files" },
	},
	run: (ctx) => {
		const { dir, template, force } = ctx.values;
		console.log(init(dir ?? ".", template, force ?? false));
	},
});

await cli(
	process.argv.slice(2),
	{ description: "Benchmark CLI" },
	{
		name: "bench",
		version: "1.2.3",
		// gunshi prints a header before each command's output by default.
		renderHeader: null,
		subCommands: { greet: greetCommand, add: addCommand, init: initCommand },
	},
);
