import { createFileRoute } from "@tanstack/react-router";

import { serveGithubStars } from "@/lib/github-stars";

export const Route = createFileRoute("/api/github-stars")({
	server: {
		handlers: {
			GET: serveGithubStars,
		},
	},
});
