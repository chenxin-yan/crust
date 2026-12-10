import yargs from "yargs";
import { hideBin } from "yargs/helpers";

import { add, greet, init } from "./actions.ts";

await yargs(hideBin(process.argv))
	.scriptName("bench")
	.usage("Benchmark CLI")
	.version("1.2.3")
	.command(
		"greet <name>",
		"Greet someone",
		(command) =>
			command
				.positional("name", { type: "string", describe: "Who to greet", demandOption: true })
				.option("greeting", {
					alias: "g",
					type: "string",
					describe: "Greeting to use",
					default: "Hello",
				})
				.option("times", { alias: "t", type: "number", describe: "Times to repeat", default: 1 })
				.option("shout", {
					alias: "s",
					type: "boolean",
					describe: "Upper-case the greeting",
					default: false,
				}),
		(argv) => {
			console.log(greet(argv.name, argv.greeting, argv.times, argv.shout));
		},
	)
	.command(
		"add <a> <b>",
		"Add two numbers",
		(command) =>
			command
				.positional("a", { type: "number", describe: "First number", demandOption: true })
				.positional("b", { type: "number", describe: "Second number", demandOption: true }),
		(argv) => {
			console.log(add(argv.a, argv.b));
		},
	)
	.command(
		"init [dir]",
		"Create a project",
		(command) =>
			command
				.positional("dir", { type: "string", describe: "Target directory", default: "." })
				.option("template", { type: "string", describe: "Template to use", default: "default" })
				.option("force", {
					alias: "f",
					type: "boolean",
					describe: "Overwrite existing files",
					default: false,
				}),
		(argv) => {
			console.log(init(argv.dir, argv.template, argv.force));
		},
	)
	.demandCommand(1)
	.strict()
	.help()
	.parseAsync();
