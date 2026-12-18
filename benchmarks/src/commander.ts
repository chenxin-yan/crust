import { Command } from "commander";

import { add, greet, init } from "./actions.ts";

const program = new Command("bench").description("Benchmark CLI").version("1.2.3");

program
	.command("greet")
	.description("Greet someone")
	.argument("<name>", "Who to greet")
	.option("-g, --greeting <text>", "Greeting to use", "Hello")
	.option("-t, --times <count>", "Times to repeat", Number, 1)
	.option("-s, --shout", "Upper-case the greeting", false)
	.action((name: string, options: { greeting: string; times: number; shout: boolean }) => {
		console.log(greet(name, options.greeting, options.times, options.shout));
	});

program
	.command("add")
	.description("Add two numbers")
	.argument("<a>", "First number", Number)
	.argument("<b>", "Second number", Number)
	.action((a: number, b: number) => {
		console.log(add(a, b));
	});

program
	.command("init")
	.description("Create a project")
	.argument("[dir]", "Target directory", ".")
	.option("--template <name>", "Template to use", "default")
	.option("-f, --force", "Overwrite existing files", false)
	.action((dir: string, options: { template: string; force: boolean }) => {
		console.log(init(dir, options.template, options.force));
	});

await program.parseAsync();
