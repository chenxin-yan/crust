declare module "cloudflare:workers" {
	export const env: {
		POSTHOG_PROJECT_TOKEN?: string;
		TELEMETRY_LIMIT: { limit(input: { key: string }): Promise<{ success: boolean }> };
	};
	export function waitUntil(task: Promise<unknown>): void;
}
