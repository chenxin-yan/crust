import { basename } from "node:path";

import { Args, Command, execute, Flags } from "@oclif/core";

import { greet } from "../../src/actions.ts";

export const COMMANDS: Record<string, Command.Class> = {};

for (const task of ["task-001"]) {
	class Task extends Command {
		static override description = "Run " + task;
		static override args = { name: Args.string({ description: "Name", required: true }) };
		static override flags = {
			greeting: Flags.string({ char: "g", description: "Greeting", default: "Hello" }),
			times: Flags.integer({ char: "t", description: "Repetitions", default: 1 }),
			shout: Flags.boolean({ char: "s", description: "Shout", default: false }),
		};

		async run() {
			const { args, flags } = await this.parse(Task);
			this.log(task + " " + greet(args.name, flags.greeting, flags.times, flags.shout));
		}
	}
	COMMANDS[task] = Task;
}

// As in src/oclif.ts, the explicit loader imports this module again.
void execute({
	dir: import.meta.url,
	loadOptions: {
		root: import.meta.dirname,
		pjson: {
			name: "bench",
			version: "1.2.3",
			type: "module",
			description: "Benchmark CLI",
			oclif: {
				bin: "bench",
				commands: {
					strategy: "explicit",
					target: `./${basename(import.meta.filename)}`,
					identifier: "COMMANDS",
				},
			},
		},
	},
});
