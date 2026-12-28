import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { setupRouterGTIntegration } from "gt-tanstack-start";

import { NotFound } from "@/components/not-found";

import { routeTree } from "./routeTree.gen";

export function getRouter() {
	const router = createTanStackRouter({
		routeTree,
		defaultPreload: "intent",
		scrollRestoration: true,
		defaultNotFoundComponent: NotFound,
	});
	// The optional {-$lang} routes and Fumadocs links already include locale prefixes.
	setupRouterGTIntegration({ router, localeRewrite: false });
	return router;
}
