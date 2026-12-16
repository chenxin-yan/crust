//#region usage
import { execute, Crust, defineCommand } from "crustjs";
import { telemetry } from "crustjs/extensions";
import type { TelemetryOptions } from "crustjs/extensions";

const app = new Crust("acme")
	.extend(
		telemetry({
			env: "ACME_TELEMETRY",
			enabled: "opt-in",
			send: async (event, { signal }) => {
				await fetch("https://telemetry.acme.dev/events", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(event),
					signal,
				});
			},
		}),
	)
	.add(defineCommand("deploy", (command) => command.action(() => {})));

await execute(app);
//#endregion

export function renamed(send: TelemetryOptions["send"]) {
	//#region command
	// `acme analytics`, `acme analytics enable`, `acme analytics disable`
	const cli = new Crust("acme").extend(
		telemetry({ env: "ACME_TELEMETRY", enabled: "opt-in", send, commandName: "analytics" }),
	);
	//#endregion
	return cli;
}
