import { defineCommand, runMain } from "citty";

import { add, greet, init } from "./actions.ts";

const main = defineCommand({
	meta: { name: "bench", version: "1.2.3", description: "Benchmark CLI" },
	subCommands: {
		greet: defineCommand({
			meta: { name: "greet", description: "Greet someone" },
			args: {
				name: { type: "positional", description: "Who to greet", required: true },
				greeting: { type: "string", alias: "g", description: "Greeting to use", default: "Hello" },
				// citty has no number type.
				times: { type: "string", alias: "t", description: "Times to repeat", default: "1" },
				shout: { type: "boolean", alias: "s", description: "Upper-case the greeting" },
			},
			run({ args }) {
				console.log(greet(args.name, args.greeting, Number(args.times), args.shout ?? false));
			},
		}),
		add: defineCommand({
			meta: { name: "add", description: "Add two numbers" },
			args: {
				a: { type: "positional", description: "First number", required: true },
				b: { type: "positional", description: "Second number", required: true },
			},
			run({ args }) {
				console.log(add(Number(args.a), Number(args.b)));
			},
		}),
		init: defineCommand({
			meta: { name: "init", description: "Create a project" },
			args: {
				dir: { type: "positional", description: "Target directory", default: "." },
				template: { type: "string", description: "Template to use", default: "default" },
				force: { type: "boolean", alias: "f", description: "Overwrite existing files" },
			},
			run({ args }) {
				console.log(init(args.dir, args.template, args.force ?? false));
			},
		}),
	},
});

await runMain(main);
