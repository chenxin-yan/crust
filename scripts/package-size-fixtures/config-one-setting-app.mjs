import { defineCommand, execute, defineFlag } from "crustjs";
import { configFlags } from "crustjs/config";

import { config } from "./config-one-setting.mjs";

const app = defineCommand("probe")
	.flags({ name: defineFlag({ type: "string", default: "world" }) })
	.extend(configFlags(config))
	.action(({ flags, stdout }) => stdout(`Hello ${flags.name}`));

await execute(app);
