// Wrangler generates the bindings in wrangler.jsonc. This secret is optional:
// removing it stops forwarding without preventing a deployment.
declare namespace Cloudflare {
	interface Env {
		POSTHOG_PROJECT_TOKEN?: string;
	}
}
