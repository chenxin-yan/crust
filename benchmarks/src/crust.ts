import { execute, Crust } from "crustjs";
import { help, version } from "crustjs/extensions";

import { add, greet, init } from "./actions.ts";

const app = new Crust("bench", { description: "Benchmark CLI", version: "1.2.3" })
	.extend(version(), help())
	.command("greet", { description: "Greet someone" }, (command) =>
		command
			.args({ name: "name", type: "string", description: "Who to greet", required: true })
			.flags({
				greeting: {
					type: "string",
					short: "g",
					description: "Greeting to use",
					default: "Hello",
				},
				times: { type: "number", short: "t", description: "Times to repeat", default: 1 },
				shout: { type: "boolean", short: "s", description: "Upper-case the greeting" },
			})
			.action(({ args, flags, stdout }) => {
				stdout(greet(args.name, flags.greeting, flags.times, flags.shout ?? false));
			}),
	)
	.command("add", { description: "Add two numbers" }, (command) =>
		command
			.args(
				{ name: "a", type: "number", description: "First number", required: true },
				{ name: "b", type: "number", description: "Second number", required: true },
			)
			.action(({ args, stdout }) => {
				stdout(add(args.a, args.b));
			}),
	)
	.command("init", { description: "Create a project" }, (command) =>
		command
			.args({ name: "dir", type: "string", description: "Target directory", default: "." })
			.flags({
				template: { type: "string", description: "Template to use", default: "default" },
				force: { type: "boolean", short: "f", description: "Overwrite existing files" },
			})
			.action(({ args, flags, stdout }) => {
				stdout(init(args.dir, flags.template, flags.force ?? false));
			}),
	);

await execute(app);
