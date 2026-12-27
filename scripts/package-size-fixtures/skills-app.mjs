import { defineCommand, execute, defineFlag } from "crustjs";

import { agentSkills } from "./skills.mjs";

const app = defineCommand("probe")
	.flags({ name: defineFlag({ type: "string", default: "world" }) })
	.extend(agentSkills)
	.action(({ flags, stdout }) => stdout(`Hello ${flags.name}`));

await execute(app);
