import { createRouter as createTanStackRouter, ErrorComponent } from "@tanstack/react-router";
import { setupRouterGTIntegration } from "gt-tanstack-start";

import { NotFound } from "@/components/not-found";
import { reportBrowserFault } from "@/lib/analytics";

import { routeTree } from "./routeTree.gen";

export function getRouter() {
	const router = createTanStackRouter({
		routeTree,
		defaultPreload: "intent",
		scrollRestoration: true,
		defaultNotFoundComponent: NotFound,
		defaultOnCatch: reportBrowserFault,
		defaultErrorComponent: ErrorComponent,
	});
	// The optional {-$lang} routes and Fumadocs links already include locale prefixes.
	setupRouterGTIntegration({ router, localeRewrite: false });
	return router;
}
