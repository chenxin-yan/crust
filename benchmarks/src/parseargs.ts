// No framework: `node:util` parseArgs with hand-written routing and help. The floor a framework's cost is read against.
import { parseArgs } from "node:util";

import { add, greet, init } from "./actions.ts";

const help = {
	root: `bench - Benchmark CLI

Usage:
  bench <command> [options]

Commands:
  greet <name>   Greet someone
  add <a> <b>    Add two numbers
  init [dir]     Create a project

Options:
  -h, --help     Show help
  -v, --version  Show version number`,
	greet: `bench greet - Greet someone

Usage:
  bench greet <name> [options]

Options:
  -g, --greeting <text>  Greeting to use (default: Hello)
  -t, --times <count>    Times to repeat (default: 1)
  -s, --shout            Upper-case the greeting
  -h, --help             Show help`,
	add: `bench add - Add two numbers

Usage:
  bench add <a> <b>

Options:
  -h, --help  Show help`,
	init: `bench init - Create a project

Usage:
  bench init [dir] [options]

Options:
  --template <name>  Template to use (default: default)
  -f, --force        Overwrite existing files
  -h, --help         Show help`,
};

function fail(message: string): never {
	console.error(message);
	process.exit(2);
}

const [command, ...rest] = process.argv.slice(2);
const helpFlag = { help: { type: "boolean", short: "h" } } as const;

switch (command) {
	case "greet": {
		const { values, positionals } = parseArgs({
			args: rest,
			allowPositionals: true,
			options: {
				...helpFlag,
				greeting: { type: "string", short: "g", default: "Hello" },
				times: { type: "string", short: "t", default: "1" },
				shout: { type: "boolean", short: "s", default: false },
			},
		});
		if (values.help) {
			console.log(help.greet);
			break;
		}
		const [name] = positionals;
		if (name === undefined) {
			fail('Missing required argument "<name>"');
		}
		console.log(greet(name, values.greeting, Number(values.times), values.shout));
		break;
	}
	case "add": {
		const { values, positionals } = parseArgs({
			args: rest,
			allowPositionals: true,
			options: helpFlag,
		});
		if (values.help) {
			console.log(help.add);
			break;
		}
		const [a, b] = positionals;
		if (a === undefined || b === undefined) {
			fail('Missing required arguments "<a> <b>"');
		}
		console.log(add(Number(a), Number(b)));
		break;
	}
	case "init": {
		const { values, positionals } = parseArgs({
			args: rest,
			allowPositionals: true,
			options: {
				...helpFlag,
				template: { type: "string", default: "default" },
				force: { type: "boolean", short: "f", default: false },
			},
		});
		if (values.help) {
			console.log(help.init);
			break;
		}
		console.log(init(positionals[0] ?? ".", values.template, values.force));
		break;
	}
	case "-v":
	case "--version":
		console.log("1.2.3");
		break;
	case "-h":
	case "--help":
	case undefined:
		console.log(help.root);
		break;
	default:
		fail(`Unknown command "${command}"`);
}
