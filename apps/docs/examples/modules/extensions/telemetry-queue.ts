import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { stateDir } from "@crustjs/store";
import { execute, defineCommand } from "crustjs";
import { telemetry } from "crustjs/extensions";

const queue = join(stateDir("acme"), "telemetry.ndjson");

const app = defineCommand("acme")
	.extend(
		telemetry({
			env: "ACME_TELEMETRY",
			enabled: "opt-in",
			// One local append: the command waits for no network. On Linux and macOS the modes make a
			// new directory and file readable by the user only.
			send: async (event) => {
				await mkdir(dirname(queue), { recursive: true, mode: 0o700 });
				await appendFile(queue, `${JSON.stringify(event)}\n`, { mode: 0o600 });
			},
		}),
	)
	.add(defineCommand("deploy").action(() => {}));

await execute(app);
