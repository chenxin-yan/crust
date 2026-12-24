import { writeProcessOutput } from "@crustjs/utils/terminal";

import { telemetry } from "../../../src/extensions/telemetry.ts";
import { execute, defineCommand } from "../../../src/index.ts";

// Every event `send` receives goes to stderr, so the test sees what each process sent.
const app = defineCommand("acme")
	.extend(
		telemetry({
			env: "ACME_TELEMETRY",
			enabled: "opt-out",
			send: async (event) => {
				writeProcessOutput(2, `sent ${event.command.join(" ")}\n`);
			},
		}),
	)
	.add(defineCommand("deploy").action(() => {}));

await execute(app);
