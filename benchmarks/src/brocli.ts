import { boolean, command, number, positional, run, string } from "@drizzle-team/brocli";

import { add, greet, init } from "./actions.ts";

await run(
	[
		command({
			name: "greet",
			desc: "Greet someone",
			options: {
				name: positional().desc("Who to greet").required(),
				greeting: string().alias("g").desc("Greeting to use").default("Hello"),
				times: number().alias("t").desc("Times to repeat").default(1),
				shout: boolean().alias("s").desc("Upper-case the greeting").default(false),
			},
			handler: (options) => {
				console.log(greet(options.name, options.greeting, options.times, options.shout));
			},
		}),
		command({
			name: "add",
			desc: "Add two numbers",
			options: {
				a: positional().desc("First number").required(),
				b: positional().desc("Second number").required(),
			},
			handler: (options) => {
				console.log(add(Number(options.a), Number(options.b)));
			},
		}),
		command({
			name: "init",
			desc: "Create a project",
			options: {
				dir: positional().desc("Target directory").default("."),
				template: string().desc("Template to use").default("default"),
				force: boolean().alias("f").desc("Overwrite existing files").default(false),
			},
			handler: (options) => {
				console.log(init(options.dir, options.template, options.force));
			},
		}),
	],
	{ name: "bench", description: "Benchmark CLI", version: "1.2.3" },
);
