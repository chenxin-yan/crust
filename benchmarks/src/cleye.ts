import { cli, command } from "cleye";

import { add, greet, init } from "./actions.ts";

cli({
	name: "bench",
	version: "1.2.3",
	help: { description: "Benchmark CLI" },
	commands: [
		command(
			{
				name: "greet",
				help: { description: "Greet someone" },
				parameters: ["<name>"],
				flags: {
					greeting: {
						type: String,
						alias: "g",
						description: "Greeting to use",
						default: "Hello",
					},
					times: { type: Number, alias: "t", description: "Times to repeat", default: 1 },
					shout: { type: Boolean, alias: "s", description: "Upper-case the greeting" },
				},
			},
			(argv) => {
				console.log(
					greet(argv._.name, argv.flags.greeting, argv.flags.times, argv.flags.shout ?? false),
				);
			},
		),
		command(
			{ name: "add", help: { description: "Add two numbers" }, parameters: ["<a>", "<b>"] },
			(argv) => {
				console.log(add(Number(argv._.a), Number(argv._.b)));
			},
		),
		command(
			{
				name: "init",
				help: { description: "Create a project" },
				parameters: ["[dir]"],
				flags: {
					template: { type: String, description: "Template to use", default: "default" },
					force: { type: Boolean, alias: "f", description: "Overwrite existing files" },
				},
			},
			(argv) => {
				console.log(init(argv._.dir ?? ".", argv.flags.template, argv.flags.force ?? false));
			},
		),
	],
});
