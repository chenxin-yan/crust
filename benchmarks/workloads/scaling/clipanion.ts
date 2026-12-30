import { Builtins, Cli, Command, Option } from "clipanion";
import * as t from "typanion";

import { greet } from "../../src/actions.ts";

const cli = new Cli({ binaryLabel: "Benchmark CLI", binaryName: "bench", binaryVersion: "1.2.3" });

for (const task of ["task-001"]) {
	class Task extends Command {
		static override paths = [[task]];
		static override usage = Command.Usage({ description: "Run " + task });

		name = Option.String();
		greeting = Option.String("-g,--greeting", "Hello", { description: "Greeting" });
		times = Option.String("-t,--times", "1", {
			description: "Repetitions",
			validator: t.isNumber(),
		});
		shout = Option.Boolean("-s,--shout", false, { description: "Shout" });

		async execute() {
			this.context.stdout.write(
				task + " " + greet(this.name, this.greeting, this.times, this.shout) + "\n",
			);
		}
	}
	cli.register(Task);
}

cli.register(Builtins.HelpCommand);
cli.register(Builtins.VersionCommand);
await cli.runExit(process.argv.slice(2));
