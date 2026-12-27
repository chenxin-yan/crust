import { createFileRoute } from "@tanstack/react-router";
import { env, waitUntil } from "cloudflare:workers";

import { collect } from "@/lib/collector";
import { source } from "@/lib/source";

const pages = new Set(source.getPages("en").map((page) => page.url));

export const Route = createFileRoute("/api/telemetry")({
	server: {
		handlers: {
			POST: ({ request }) => collect(request, env, waitUntil, pages),
		},
	},
});
