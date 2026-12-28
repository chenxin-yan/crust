import { env, waitUntil as defer } from "cloudflare:workers";

export function waitUntil(task: Promise<unknown>) {
	defer(task);
}

// Keep Worker globals out of the browser's DOM types. Read bindings per request.
export function telemetryBindings() {
	return {
		token: env.POSTHOG_PROJECT_TOKEN,
		allow: async (key: string) => (await env.TELEMETRY_LIMIT.limit({ key })).success,
		waitUntil,
	};
}
