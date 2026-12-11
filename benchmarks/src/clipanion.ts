import { Builtins, Cli, Command, Option } from "clipanion";
import * as t from "typanion";

import { add, greet, init } from "./actions.ts";

class GreetCommand extends Command {
	static override paths = [["greet"]];
	static override usage = Command.Usage({ description: "Greet someone" });

	name = Option.String();
	greeting = Option.String("-g,--greeting", "Hello", { description: "Greeting to use" });
	times = Option.String("-t,--times", "1", {
		description: "Times to repeat",
		validator: t.isNumber(),
	});
	shout = Option.Boolean("-s,--shout", false, { description: "Upper-case the greeting" });

	async execute() {
		this.context.stdout.write(`${greet(this.name, this.greeting, this.times, this.shout)}\n`);
	}
}

class AddCommand extends Command {
	static override paths = [["add"]];
	static override usage = Command.Usage({ description: "Add two numbers" });

	a = Option.String({ validator: t.isNumber() });
	b = Option.String({ validator: t.isNumber() });

	async execute() {
		this.context.stdout.write(`${add(this.a, this.b)}\n`);
	}
}

class InitCommand extends Command {
	static override paths = [["init"]];
	static override usage = Command.Usage({ description: "Create a project" });

	dir = Option.String({ required: false });
	template = Option.String("--template", "default", { description: "Template to use" });
	force = Option.Boolean("-f,--force", false, { description: "Overwrite existing files" });

	async execute() {
		this.context.stdout.write(`${init(this.dir ?? ".", this.template, this.force)}\n`);
	}
}

const cli = new Cli({ binaryLabel: "Benchmark CLI", binaryName: "bench", binaryVersion: "1.2.3" });
cli.register(GreetCommand);
cli.register(AddCommand);
cli.register(InitCommand);
cli.register(Builtins.HelpCommand);
cli.register(Builtins.VersionCommand);
await cli.runExit(process.argv.slice(2));
