import { ArgumentParser } from "argparse";

import { add, greet, init } from "./actions.ts";

const parser = new ArgumentParser({ prog: "bench", description: "Benchmark CLI" });
parser.add_argument("-v", "--version", { action: "version", version: "1.2.3" });
const commands = parser.add_subparsers({ dest: "command", required: true });

const greetCommand = commands.add_parser("greet", { help: "Greet someone" });
greetCommand.add_argument("name", { help: "Who to greet" });
greetCommand.add_argument("-g", "--greeting", { default: "Hello", help: "Greeting to use" });
greetCommand.add_argument("-t", "--times", { type: "int", default: 1, help: "Times to repeat" });
greetCommand.add_argument("-s", "--shout", {
	action: "store_true",
	help: "Upper-case the greeting",
});

const addCommand = commands.add_parser("add", { help: "Add two numbers" });
addCommand.add_argument("a", { type: "float", help: "First number" });
addCommand.add_argument("b", { type: "float", help: "Second number" });

const initCommand = commands.add_parser("init", { help: "Create a project" });
initCommand.add_argument("dir", { nargs: "?", default: ".", help: "Target directory" });
initCommand.add_argument("--template", { default: "default", help: "Template to use" });
initCommand.add_argument("-f", "--force", {
	action: "store_true",
	help: "Overwrite existing files",
});

const args: {
	command: "greet" | "add" | "init";
	name: string;
	greeting: string;
	times: number;
	shout: boolean;
	a: number;
	b: number;
	dir: string;
	template: string;
	force: boolean;
} = parser.parse_args();

switch (args.command) {
	case "greet":
		console.log(greet(args.name, args.greeting, args.times, args.shout));
		break;
	case "add":
		console.log(add(args.a, args.b));
		break;
	case "init":
		console.log(init(args.dir, args.template, args.force));
		break;
}
