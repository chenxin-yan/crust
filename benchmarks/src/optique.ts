import { object, or } from "@optique/core/constructs";
import { message } from "@optique/core/message";
import { optional, withDefault } from "@optique/core/modifiers";
import { argument, command, constant, option } from "@optique/core/primitives";
import { float, integer, string } from "@optique/core/valueparser";
import { run } from "@optique/run";

import { add, greet, init } from "./actions.ts";

const parser = or(
	command(
		"greet",
		object({
			command: constant("greet"),
			name: argument(string({ metavar: "NAME" }), { description: message`Who to greet` }),
			greeting: withDefault(
				option("-g", "--greeting", string(), { description: message`Greeting to use` }),
				"Hello",
			),
			times: withDefault(
				option("-t", "--times", integer(), { description: message`Times to repeat` }),
				1,
			),
			shout: option("-s", "--shout", { description: message`Upper-case the greeting` }),
		}),
		{ description: message`Greet someone` },
	),
	command(
		"add",
		object({
			command: constant("add"),
			a: argument(float({ metavar: "A" }), { description: message`First number` }),
			b: argument(float({ metavar: "B" }), { description: message`Second number` }),
		}),
		{ description: message`Add two numbers` },
	),
	command(
		"init",
		object({
			command: constant("init"),
			dir: optional(
				argument(string({ metavar: "DIR" }), { description: message`Target directory` }),
			),
			template: withDefault(
				option("--template", string(), { description: message`Template to use` }),
				"default",
			),
			force: option("-f", "--force", { description: message`Overwrite existing files` }),
		}),
		{ description: message`Create a project` },
	),
);

const result = run(parser, {
	programName: "bench",
	brief: message`Benchmark CLI`,
	help: "option",
	version: "1.2.3",
});

switch (result.command) {
	case "greet":
		console.log(greet(result.name, result.greeting, result.times, result.shout));
		break;
	case "add":
		console.log(add(result.a, result.b));
		break;
	case "init":
		console.log(init(result.dir ?? ".", result.template, result.force));
		break;
}
