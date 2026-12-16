import { execute, Crust, defineCommand, defineFlag } from "crustjs";

// [!code highlight]
const format = defineFlag({ type: "string", default: "json" });
const print = defineCommand("print", (command) =>
	command.flags({ format }).action(({ flags, stdout }) => stdout(`print as ${flags.format}`)),
);
const inspect = defineCommand("inspect", (command) =>
	command.flags({ format }).action(({ flags, stdout }) => stdout(`inspect as ${flags.format}`)),
);

await execute(new Crust("tools").add(print, inspect));
