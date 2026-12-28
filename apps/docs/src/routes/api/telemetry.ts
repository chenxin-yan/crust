import { createFileRoute } from "@tanstack/react-router";

import { collect } from "@/lib/collector";
import { source } from "@/lib/source";
import { telemetryBindings } from "@/worker/bindings.server";

const pages = new Set(source.getPages("en").map((page) => page.url));

export const Route = createFileRoute("/api/telemetry")({
	server: {
		handlers: {
			POST: ({ request }) => collect(request, telemetryBindings(), pages),
		},
	},
});
