import { createFileRoute } from "@tanstack/react-router";

import { serveSearchIndex } from "@/lib/source";

export const Route = createFileRoute("/api/search/{$locale}.json")({
	server: {
		handlers: {
			GET: ({ params }) => serveSearchIndex(params.locale),
		},
	},
});
