//#region usage
import { execute, defineCommand } from "crustjs";
import { telemetry } from "crustjs/extensions";

const app = defineCommand("acme")
	.extend(
		telemetry({
			env: "ACME_TELEMETRY",
			enabled: "opt-in",
			send: async (event, { signal }) => {
				await fetch("https://telemetry.acme.dev/events", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(event),
					redirect: "error",
					signal,
				});
			},
		}),
	)
	.add(defineCommand("deploy").action(() => {}));

await execute(app);
//#endregion

//#region preview
import type { TelemetryOptions } from "crustjs/extensions";

export const preview: TelemetryOptions["send"] = async (event, ctx) => {
	if (ctx.interactive) {
		ctx.stderr(JSON.stringify(event));
	}
};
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
