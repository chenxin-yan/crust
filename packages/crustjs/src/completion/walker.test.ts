import { describe, expect, it } from "vite-plus/test";

import { defined } from "../../tests/completion/helpers.ts";
import { snapshot, Crust, defineCommand } from "../index.ts";
import type { AnyCrust } from "../index.ts";
import { completion } from "./index.ts";
import { walkCommand } from "./walker.ts";

async function walk(app: AnyCrust) {
	return walkCommand(await snapshot(app));
}

describe("walkCommand", () => {
	it("captures flat flags with type, spellings, description, multiple, and takesValue", async () => {
		const app = new Crust("mycli").flags({
			verbose: { type: "boolean", short: "v", description: "Verbose output" },
			name: { type: "string", description: "Name to greet", aliases: ["nm"] },
			tag: { type: "string", multiple: true },
		});
		const spec = await walk(app);
		const byName = Object.fromEntries(spec.flags.map((f) => [f.name, f]));

		expect(byName.verbose).toEqual({
			name: "verbose",
			spellings: ["-v", "--verbose"],
			type: "boolean",
			description: "Verbose output",
			takesValue: false,
		});
		expect(byName.name).toEqual({
			name: "name",
			spellings: ["--name", "--nm"],
			type: "string",
			description: "Name to greet",
			takesValue: true,
		});
		expect(byName.tag).toEqual({
			name: "tag",
			spellings: ["--tag"],
			type: "string",
			takesValue: true,
			multiple: true,
		});
	});

	it("completes an exclusive group's members and leaves hidden flags out", async () => {
		const app = new Crust("mycli").flags({
			secret: { type: "boolean", hidden: true },
			scope: {
				type: "exclusive",
				flags: { "org-id": { type: "string" }, all: { type: "boolean" } },
			},
		});
		expect((await walk(app)).flags.map((flag) => flag.spellings)).toEqual([
			["--org-id"],
			["--all"],
		]);
	});

	it("completes a count as a repeatable switch and an integer as a number", async () => {
		const app = new Crust("mycli").flags({
			verbose: { type: "count", short: "v" },
			port: { type: "integer" },
		});
		const [verbose, port] = (await walk(app)).flags;
		expect(verbose).toEqual({
			name: "verbose",
			spellings: ["-v", "--verbose"],
			type: "boolean",
			takesValue: false,
			multiple: true,
		});
		expect(port).toEqual({
			name: "port",
			spellings: ["--port"],
			type: "number",
			takesValue: true,
		});
	});

	it("captures positional args with required, variadic, type, and description", async () => {
		const app = new Crust("mycli").args(
			{ name: "input", type: "string", required: true, description: "Input file" },
			{ name: "extra", type: "string", variadic: true },
		);
		const spec = await walk(app);

		expect(spec.args).toEqual([
			{
				name: "input",
				type: "string",
				required: true,
				variadic: false,
				description: "Input file",
			},
			{ name: "extra", type: "string", required: false, variadic: true },
		]);
	});

	it("captures choices on string flags and string args", async () => {
		const app = new Crust("mycli")
			.flags({ target: { type: "string", choices: ["browser", "bun", "node"] } })
			.args({ name: "shell", type: "string", required: true, choices: ["bash", "zsh", "fish"] });
		const spec = await walk(app);
		expect(spec.flags.find((f) => f.name === "target")?.choices).toEqual([
			"browser",
			"bun",
			"node",
		]);
		expect(spec.args[0]?.choices).toEqual(["bash", "zsh", "fish"]);
	});

	it("filters hidden subcommands recursively and preserves aliases", async () => {
		const app = new Crust("mycli").add(
			defineCommand("secret", { hidden: true }, (command) => command),
			defineCommand(
				"issue",
				{ description: "Build artifact", aliases: ["issues", "i"] },
				(command) => command,
			),
		);
		const spec = await walk(app);
		expect(spec.subCommands.map((s) => s.name)).toEqual(["issue"]);
		expect(spec.subCommands[0]?.aliases).toEqual(["issues", "i"]);
	});

	it("strips ANSI escapes and drops empty descriptions", async () => {
		const ESC = "\u001b";
		const app = new Crust("mycli", { description: `${ESC}[1mcolored desc${ESC}[0m` })
			.flags({
				verbose: { type: "boolean", description: `${ESC}[2mverbose${ESC}[0m` },
				empty: { type: "string", description: "" },
			})
			.args({ name: "input", type: "string", description: `${ESC}[33minput desc${ESC}[0m` })
			.add(
				defineCommand("kid", { description: `${ESC}[31mred kid${ESC}[0m` }, (command) => command),
			);
		const spec = await walk(app);
		expect(spec.description).toBe("colored desc");
		expect(spec.flags[0]?.description).toBe("verbose");
		expect(spec.flags[1]?.description).toBeUndefined();
		expect(spec.args[0]?.description).toBe("input desc");
		expect(spec.subCommands[0]?.description).toBe("red kid");
	});
});

describe("walkCommand — url/path/json valueCompletion", () => {
	it("normalises special flag types", async () => {
		const app = new Crust("mycli").flags({
			endpoint: { type: "url" },
			out: { type: "path" },
			config: { type: "json" },
		});
		const by = Object.fromEntries((await walk(app)).flags.map((f) => [f.name, f]));
		expect(by.endpoint?.valueCompletion).toBe("none");
		expect(by.out?.valueCompletion).toBe("files");
		expect(by.config?.valueCompletion).toBe("none");
	});
});

/** A complete function that offers nothing. */
const complete = () => [];

describe("walkCommand — complete and punctuation shorts", () => {
	it("gives a definition with a complete function the address __complete reads", async () => {
		const app = new Crust("mycli", { version: "1.0.0" })
			.extend(completion())
			.flags({ quiet: { type: "boolean" } })
			.add(
				defineCommand("deploy", (command) =>
					command
						.args({ name: "service", type: "string", choices: ["api server"], complete })
						.flags({
							region: { type: "string", choices: ["us east"], complete },
							scope: { type: "exclusive", flags: { team: { type: "string", complete } } },
							plain: { type: "string" },
						})
						.action(() => {}),
				),
			);
		const spec = await walk(app);
		const deploy = defined(
			spec.subCommands.find((command) => command.name === "deploy"),
			"the deploy command",
		);
		expect(deploy.args[0]?.complete).toBe("mycli deploy service");
		// The complete function replaces the choices, so a space in them does not stop the walk.
		expect(deploy.args[0]?.choices).toBeUndefined();
		expect(deploy.flags[0]?.choices).toBeUndefined();
		expect(deploy.flags.map((flag) => [flag.name, flag.complete])).toEqual([
			["region", "mycli deploy --region"],
			["team", "mycli deploy --team"],
			["plain", undefined],
		]);
		expect(spec.flags.find((flag) => flag.name === "quiet")?.complete).toBeUndefined();
	});

	it("accepts any short Core accepts, such as ripgrep's -.", async () => {
		const app = new Crust("mycli").flags({
			hidden: { type: "boolean", short: "." },
			money: { type: "string", short: "$" },
		});
		expect((await walk(app)).flags.map((flag) => flag.spellings)).toEqual([
			["-.", "--hidden"],
			["-$", "--money"],
		]);
	});
});
