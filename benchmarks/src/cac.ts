import { cac } from "cac";

import { add, greet, init } from "./actions.ts";

const cli = cac("bench");

cli
	.command("greet <name>", "Greet someone")
	.option("-g, --greeting <text>", "Greeting to use", { default: "Hello" })
	.option("-t, --times <count>", "Times to repeat", { default: 1 })
	.option("-s, --shout", "Upper-case the greeting")
	.action((name: string, options: { greeting: string; times: number; shout?: boolean }) => {
		console.log(greet(name, options.greeting, options.times, options.shout ?? false));
	});

cli.command("add <a> <b>", "Add two numbers").action((a: string, b: string) => {
	console.log(add(Number(a), Number(b)));
});

cli
	.command("init [dir]", "Create a project")
	.option("--template <name>", "Template to use", { default: "default" })
	.option("-f, --force", "Overwrite existing files")
	.action((dir: string | undefined, options: { template: string; force?: boolean }) => {
		console.log(init(dir ?? ".", options.template, options.force ?? false));
	});

cli.help();
cli.version("1.2.3");
cli.parse();
