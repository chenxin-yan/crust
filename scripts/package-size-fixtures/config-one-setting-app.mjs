import { defineCommand, execute, defineFlag } from "crustjs";

import { config } from "./config-one-setting.mjs";

const app = defineCommand("probe")
	.flags({ name: defineFlag({ type: "string", default: "world" }) })
	.extend(config.extension)
	.action(({ flags, stdout }) => stdout(`Hello ${flags.name}`));

await execute(app);
