// A consumer that uses only telemetry(): tracks what it costs a shipped CLI,
// including the saved preference's store behind its lazy import.
import { telemetry } from "@crustjs/extensions";

export const telemetryExtension = telemetry({
	env: "ACME_TELEMETRY",
	enabled: "opt-in",
	send() {},
});
