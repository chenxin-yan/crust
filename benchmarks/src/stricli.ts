import { buildApplication, buildCommand, buildRouteMap, numberParser, run } from "@stricli/core";

import { add, greet, init } from "./actions.ts";

const routes = buildRouteMap({
	routes: {
		greet: buildCommand({
			func(flags: { greeting: string; times: number; shout: boolean }, name: string) {
				console.log(greet(name, flags.greeting, flags.times, flags.shout));
			},
			parameters: {
				flags: {
					greeting: { kind: "parsed", parse: String, brief: "Greeting to use", default: "Hello" },
					times: { kind: "parsed", parse: numberParser, brief: "Times to repeat", default: "1" },
					shout: { kind: "boolean", brief: "Upper-case the greeting", default: false },
				},
				aliases: { g: "greeting", t: "times", s: "shout" },
				positional: {
					kind: "tuple",
					parameters: [{ brief: "Who to greet", parse: String, placeholder: "name" }],
				},
			},
			docs: { brief: "Greet someone" },
		}),
		add: buildCommand({
			func(_flags: {}, a: number, b: number) {
				console.log(add(a, b));
			},
			parameters: {
				positional: {
					kind: "tuple",
					parameters: [
						{ brief: "First number", parse: numberParser, placeholder: "a" },
						{ brief: "Second number", parse: numberParser, placeholder: "b" },
					],
				},
			},
			docs: { brief: "Add two numbers" },
		}),
		init: buildCommand({
			func(flags: { template: string; force: boolean }, dir: string) {
				console.log(init(dir, flags.template, flags.force));
			},
			parameters: {
				flags: {
					template: { kind: "parsed", parse: String, brief: "Template to use", default: "default" },
					force: { kind: "boolean", brief: "Overwrite existing files", default: false },
				},
				aliases: { f: "force" },
				positional: {
					kind: "tuple",
					parameters: [
						{ brief: "Target directory", parse: String, placeholder: "dir", default: "." },
					],
				},
			},
			docs: { brief: "Create a project" },
		}),
	},
	docs: { brief: "Benchmark CLI" },
});

const app = buildApplication(routes, {
	name: "bench",
	versionInfo: { currentVersion: "1.2.3" },
});

await run(app, process.argv.slice(2), { process });
