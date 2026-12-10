// No framework: `node:util` parseArgs with hand-written routing and help. The floor a framework's cost is read against.
import { parseArgs } from "node:util";

import { add, greet, init } from "./actions.ts";

const help = `bench - Benchmark CLI

Usage:
  bench <command> [options]

Commands:
  greet <name>   Greet someone
  add <a> <b>    Add two numbers
  init [dir]     Create a project

Options:
  -h, --help     Show help
  -v, --version  Show version number`;

function fail(message: string): never {
	console.error(message);
	process.exit(2);
}

const [command, ...rest] = process.argv.slice(2);

switch (command) {
	case "greet": {
		const { values, positionals } = parseArgs({
			args: rest,
			allowPositionals: true,
			options: {
				greeting: { type: "string", short: "g", default: "Hello" },
				times: { type: "string", short: "t", default: "1" },
				shout: { type: "boolean", short: "s", default: false },
			},
		});
		const [name] = positionals;
		if (name === undefined) {
			fail('Missing required argument "<name>"');
		}
		console.log(greet(name, values.greeting, Number(values.times), values.shout));
		break;
	}
	case "add": {
		const { positionals } = parseArgs({ args: rest, allowPositionals: true });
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
				template: { type: "string", default: "default" },
				force: { type: "boolean", short: "f", default: false },
			},
		});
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
		console.log(help);
		break;
	default:
		fail(`Unknown command "${command}"`);
}
