import { createFileRoute } from "@tanstack/react-router";

import { serveGithubStars } from "@/lib/github-stars";
import { waitUntil } from "@/worker/bindings.server";

export const Route = createFileRoute("/api/github-stars")({
	server: {
		handlers: {
			GET: () => {
				const response = serveGithubStars();
				// A shared refresh must finish even if its first visitor disconnects.
				waitUntil(response);
				return response;
			},
		},
	},
});
