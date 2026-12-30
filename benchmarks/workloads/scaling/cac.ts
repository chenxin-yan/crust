import { cac } from "cac";

import { greet } from "../../src/actions.ts";

const cli = cac("bench");

for (const task of ["task-001"]) {
	cli
		.command(task + " <name>", "Run " + task)
		.option("-g, --greeting <text>", "Greeting", { default: "Hello" })
		.option("-t, --times <count>", "Repetitions", { default: 1 })
		.option("-s, --shout", "Shout")
		.action((name: string, options: { greeting: string; times: number; shout?: boolean }) => {
			console.log(
				task + " " + greet(name, options.greeting, options.times, options.shout ?? false),
			);
		});
}

cli.help();
cli.version("1.2.3");
cli.parse();
