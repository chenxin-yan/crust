import { defineCommand, runMain, type SubCommandsDef } from "citty";

import { greet } from "../../src/actions.ts";

const commands: SubCommandsDef = {};

for (const task of ["task-001"]) {
	commands[task] = () =>
		defineCommand({
			meta: { name: task, description: "Run " + task },
			args: {
				name: { type: "positional", description: "Name", required: true },
				greeting: { type: "string", alias: "g", description: "Greeting", default: "Hello" },
				times: { type: "string", alias: "t", description: "Repetitions", default: "1" },
				shout: { type: "boolean", alias: "s", description: "Shout" },
			},
			run({ args }) {
				console.log(
					task + " " + greet(args.name, args.greeting, Number(args.times), args.shout ?? false),
				);
			},
		});
}

await runMain(
	defineCommand({
		meta: { name: "bench", version: "1.2.3", description: "Benchmark CLI" },
		subCommands: commands,
	}),
);
