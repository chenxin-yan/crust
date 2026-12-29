import { collect } from "./collector";

declare const DOCS_PAGES: Array<string>;
declare const PUBLISHED_PAGES: Array<string>;
const catalogs = [new Set(DOCS_PAGES), new Set(PUBLISHED_PAGES)];

export default {
	fetch(request, env, ctx) {
		return collect(
			request,
			{
				token: env.POSTHOG_PROJECT_TOKEN,
				allow: async (key) => (await env.TELEMETRY_LIMIT.limit({ key })).success,
				waitUntil: (task) => ctx.waitUntil(task),
			},
			catalogs,
		);
	},
} satisfies ExportedHandler<Cloudflare.Env>;
