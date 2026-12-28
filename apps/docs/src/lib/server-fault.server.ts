import { env, waitUntil } from "cloudflare:workers";

import { reportServerFault } from "./collector";

export function handleFault(request: Request, error: unknown) {
	waitUntil(reportServerFault(request, error, env, waitUntil).catch(() => undefined));
}
