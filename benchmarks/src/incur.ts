import { Cli, z } from "incur";

import { add, greet, init } from "./actions.ts";

await Cli.create("bench", { description: "Benchmark CLI", version: "1.2.3" })
	.command("greet", {
		description: "Greet someone",
		args: z.object({ name: z.string().describe("Who to greet") }),
		options: z.object({
			greeting: z.string().default("Hello").describe("Greeting to use"),
			times: z.number().default(1).describe("Times to repeat"),
			shout: z.boolean().default(false).describe("Upper-case the greeting"),
		}),
		alias: { greeting: "g", times: "t", shout: "s" },
		run(c) {
			return greet(c.args.name, c.options.greeting, c.options.times, c.options.shout);
		},
	})
	.command("add", {
		description: "Add two numbers",
		args: z.object({
			a: z.coerce.number().describe("First number"),
			b: z.coerce.number().describe("Second number"),
		}),
		run(c) {
			return add(c.args.a, c.args.b);
		},
	})
	.command("init", {
		description: "Create a project",
		args: z.object({ dir: z.string().default(".").describe("Target directory") }),
		options: z.object({
			template: z.string().default("default").describe("Template to use"),
			force: z.boolean().default(false).describe("Overwrite existing files"),
		}),
		alias: { force: "f" },
		run(c) {
			return init(c.args.dir, c.options.template, c.options.force);
		},
	})
	.serve();
