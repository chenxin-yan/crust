// A consumer that uses only telemetry(): tracks what it costs a shipped CLI.
// @crustjs/store, the saved preference's store behind its lazy import, is a peer this row leaves out.
import { telemetry } from "@crustjs/extensions/telemetry";

export const telemetryExtension = telemetry({
	env: "ACME_TELEMETRY",
	enabled: "opt-in",
	send() {},
});
