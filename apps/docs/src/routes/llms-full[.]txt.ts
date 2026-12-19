import { createFileRoute } from "@tanstack/react-router";

import { serveDocsText } from "@/lib/source";

export const Route = createFileRoute("/llms-full.txt")({
	server: {
		handlers: {
			GET: ({ request }) => serveDocsText(request),
		},
	},
});
