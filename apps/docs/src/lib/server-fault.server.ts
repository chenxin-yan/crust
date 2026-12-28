import { getRequest } from "@tanstack/react-start/server";

import { telemetryBindings, waitUntil } from "@/worker/bindings.server";

import { reportServerFault } from "./collector";

export function reportRequestFault(error: unknown) {
	handleFault(getRequest(), error);
}

export function handleFault(request: Request, error: unknown) {
	waitUntil(reportServerFault(request, error, telemetryBindings()).catch(() => undefined));
}
