//#region usage
import { execute, defineCommand } from "crustjs";
import { telemetry } from "crustjs/extensions";
import type { TelemetryOptions } from "crustjs/extensions";

const app = defineCommand("acme")
	.extend(
		telemetry({
			env: "ACME_TELEMETRY",
			enabled: "opt-in",
			timeoutMs: 250,
			send: async (event, ctx) => {
				const body = JSON.stringify(event);
				if (process.env.ACME_TELEMETRY_PREVIEW === "1") {
					if (ctx.interactive) {
						ctx.stderr(body);
					}
					return;
				}
				await fetch("https://telemetry.acme.dev/events", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body,
					redirect: "error",
					signal: ctx.signal,
				});
			},
		}),
	)
	.add(defineCommand("deploy").action(() => {}));

await execute(app);
//#endregion

export function renamed(send: TelemetryOptions["send"]) {
	//#region command
	// `acme analytics`, `acme analytics enable`, `acme analytics disable`
	const cli = defineCommand("acme").extend(
		telemetry({ env: "ACME_TELEMETRY", enabled: "opt-in", send, commandName: "analytics" }),
	);
	//#endregion
	return cli;
}
