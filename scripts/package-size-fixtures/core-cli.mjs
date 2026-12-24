// Minimal executable CLI: one flag, one action. Bundled with the finished-build
// define `crust build` applies, so this row tracks what a shipped CLI pays.
import { defineCommand, execute, defineFlag } from "crustjs";

const app = defineCommand("probe")
	.flags({ name: defineFlag({ type: "string", default: "world" }) })
	.action(({ flags, stdout }) => stdout(`Hello ${flags.name}`));

await execute(app);
