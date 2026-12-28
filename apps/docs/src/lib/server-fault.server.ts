import { getRequest } from "@tanstack/react-start/server";
import { env, waitUntil } from "cloudflare:workers";

import { reportServerFault } from "./collector";

export function reportRequestFault(error: unknown) {
	handleFault(getRequest(), error);
}

export function handleFault(request: Request, error: unknown) {
	waitUntil(reportServerFault(request, error, env, waitUntil).catch(() => undefined));
}
