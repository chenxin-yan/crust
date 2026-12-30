import { execute, defineCommand, unknownCommand } from "crustjs";

const tool = defineCommand("tool")
	.args(
		{ name: "plugin", type: "string", required: true },
		// Every word after the plugin's name is its own, flags included.
		{ name: "argv", type: "string", variadic: "passthrough" },
	)
	.add(defineCommand("build").action(({ stdout }) => stdout("building")))
	.action(({ args, command, exitCode }) => {
		const { spawnSync } = process.getBuiltinModule("node:child_process");
		const child = spawnSync(`tool-${args.plugin}`, args.argv, { stdio: "inherit" });
		// No `tool-<name>` on PATH: fail as for any unknown command, with a suggestion.
		if (child.error && "code" in child.error && child.error.code === "ENOENT") {
			throw unknownCommand(command, args.plugin);
		}
		if (child.error) {
			throw child.error;
		}
		exitCode(child.status ?? 1);
	});

await execute(tool);
