import { Command } from "commander";

import { greet } from "../../src/actions.ts";

const cli = new Command("bench").description("Benchmark CLI").version("1.2.3");

for (const task of ["task-001"]) {
	cli
		.command(task)
		.description("Run " + task)
		.argument("<name>", "Name")
		.option("-g, --greeting <text>", "Greeting", "Hello")
		.option("-t, --times <count>", "Repetitions", Number, 1)
		.option("-s, --shout", "Shout", false)
		.action((name: string, options: { greeting: string; times: number; shout?: boolean }) => {
			console.log(
				task + " " + greet(name, options.greeting, options.times, options.shout ?? false),
			);
		});
}

await cli.parseAsync();
