import { execute, defineCommand, defineFlag } from "crustjs";

// [!code highlight]
const format = defineFlag({ type: "string", default: "json" });
const print = defineCommand("print")
	.flags({ format })
	.action(({ flags, stdout }) => stdout(`print as ${flags.format}`));
const inspect = defineCommand("inspect")
	.flags({ format })
	.action(({ flags, stdout }) => stdout(`inspect as ${flags.format}`));

await execute(defineCommand("tools").add(print, inspect));
