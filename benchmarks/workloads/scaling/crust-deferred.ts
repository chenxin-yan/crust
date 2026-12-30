import { defineCommand, execute, type ChildCommandDefinition } from "crustjs";
import { help, version } from "crustjs/extensions";

import { greet } from "../../src/actions.ts";

const commands: Array<ChildCommandDefinition> = [];

for (const task of ["task-001"]) {
	commands.push(
		defineCommand(task, { description: "Run " + task }).defer((command) =>
			command
				.args({ name: "name", type: "string", description: "Name", required: true })
				.flags({
					greeting: { type: "string", short: "g", description: "Greeting", default: "Hello" },
					times: { type: "number", short: "t", description: "Repetitions", default: 1 },
					shout: { type: "boolean", short: "s", description: "Shout" },
				})
				.action(({ args, flags, stdout }) =>
					stdout(task + " " + greet(args.name, flags.greeting, flags.times, flags.shout ?? false)),
				),
		),
	);
}

await execute(
	defineCommand("bench", { version: "1.2.3", description: "Benchmark CLI" })
		.extend(help(), version())
		.add(...commands),
);
