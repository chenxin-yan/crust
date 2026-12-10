// oclif finds commands through package.json. A one-file CLI uses its "explicit" strategy, which
// imports this file again for `COMMANDS`, so `execute` is not awaited: the import would wait on
// this module's own top-level await.
import { basename } from "node:path";

import { Args, Command, execute, Flags } from "@oclif/core";

import { add, greet, init } from "./actions.ts";

class Greet extends Command {
	static override description = "Greet someone";
	static override args = {
		name: Args.string({ description: "Who to greet", required: true }),
	};
	static override flags = {
		greeting: Flags.string({ char: "g", description: "Greeting to use", default: "Hello" }),
		times: Flags.integer({ char: "t", description: "Times to repeat", default: 1 }),
		shout: Flags.boolean({ char: "s", description: "Upper-case the greeting", default: false }),
	};

	async run() {
		const { args, flags } = await this.parse(Greet);
		this.log(greet(args.name, flags.greeting, flags.times, flags.shout));
	}
}

class Add extends Command {
	static override description = "Add two numbers";
	// oclif's number argument takes whole numbers only.
	static override args = {
		a: Args.custom<number>({ parse: async (input) => Number(input) })({
			description: "First number",
			required: true,
		}),
		b: Args.custom<number>({ parse: async (input) => Number(input) })({
			description: "Second number",
			required: true,
		}),
	};

	async run() {
		const { args } = await this.parse(Add);
		this.log(add(args.a, args.b));
	}
}

class Init extends Command {
	static override description = "Create a project";
	static override args = {
		dir: Args.string({ description: "Target directory", default: "." }),
	};
	static override flags = {
		template: Flags.string({ description: "Template to use", default: "default" }),
		force: Flags.boolean({ char: "f", description: "Overwrite existing files", default: false }),
	};

	async run() {
		const { args, flags } = await this.parse(Init);
		this.log(init(args.dir, flags.template, flags.force));
	}
}

export const COMMANDS = { greet: Greet, add: Add, init: Init };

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
