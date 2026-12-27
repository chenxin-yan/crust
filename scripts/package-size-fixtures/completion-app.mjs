import { defineCommand, execute, defineFlag } from "crustjs";

import { shellCompletion } from "./completion.mjs";

const app = defineCommand("probe")
	.flags({ name: defineFlag({ type: "string", default: "world" }) })
	.extend(shellCompletion)
	.action(({ flags, stdout }) => stdout(`Hello ${flags.name}`));

await execute(app);
