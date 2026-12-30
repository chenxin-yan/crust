import yargs from "yargs";
import { hideBin } from "yargs/helpers";

import { greet } from "../../src/actions.ts";

const cli = yargs(hideBin(process.argv))
	.scriptName("bench")
	.usage("Benchmark CLI")
	.version("1.2.3");

for (const task of ["task-001"]) {
	cli.command(
		task + " <name>",
		"Run " + task,
		(command) =>
			command
				.positional("name", { type: "string", demandOption: true, describe: "Name" })
				.option("greeting", { alias: "g", type: "string", describe: "Greeting", default: "Hello" })
				.option("times", { alias: "t", type: "number", describe: "Repetitions", default: 1 })
				.option("shout", { alias: "s", type: "boolean", describe: "Shout", default: false }),
		(options) =>
			console.log(task + " " + greet(options.name, options.greeting, options.times, options.shout)),
	);
}

await cli.demandCommand(1).strict().help().parseAsync();
