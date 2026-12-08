// telemetry() from the root entry, for a measured tree that predates `@crustjs/extensions/telemetry`;
// there the saved preference's store is a dependency, bundled behind its lazy import.
import { telemetry } from "@crustjs/extensions";

export const telemetryExtension = telemetry({
	env: "ACME_TELEMETRY",
	enabled: "opt-in",
	send() {},
});
