import { defineCommand, execute, defineFlag } from "crustjs";

import { telemetryExtension } from "./extensions-telemetry.mjs";

const app = defineCommand("probe")
	.flags({ name: defineFlag({ type: "string", default: "world" }) })
	.extend(telemetryExtension)
	.action(({ flags, stdout }) => stdout(`Hello ${flags.name}`));

await execute(app);
