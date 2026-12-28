import { createFileRoute } from "@tanstack/react-router";
import { waitUntil } from "cloudflare:workers";

import { serveGithubStars } from "@/lib/github-stars";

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
