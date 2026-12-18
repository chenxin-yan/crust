import sade from "sade";

import { add, greet, init } from "./actions.ts";

const program = sade("bench").version("1.2.3").describe("Benchmark CLI");

program
	.command("greet <name>")
	.describe("Greet someone")
	.option("-g, --greeting", "Greeting to use", "Hello")
	.option("-t, --times", "Times to repeat", 1)
	.option("-s, --shout", "Upper-case the greeting", false)
	.action((name: string, options: { greeting: string; times: number; shout: boolean }) => {
		console.log(greet(name, options.greeting, options.times, options.shout));
	});

program
	.command("add <a> <b>")
	.describe("Add two numbers")
	.action((a: string, b: string) => {
		console.log(add(Number(a), Number(b)));
	});

program
	.command("init [dir]")
	.describe("Create a project")
	.option("--template", "Template to use", "default")
	.option("-f, --force", "Overwrite existing files", false)
	.action((dir: string | undefined, options: { template: string; force: boolean }) => {
		console.log(init(dir ?? ".", options.template, options.force));
	});

program.parse(process.argv);
