import paths from "../dist/telemetry-pages.txt";
import { collect } from "./collector";

const pages = new Set(paths.split("\n"));

export default {
	fetch(request, env, ctx) {
		return collect(
			request,
			{
				token: env.POSTHOG_PROJECT_TOKEN,
				allow: async (key) => (await env.TELEMETRY_LIMIT.limit({ key })).success,
				waitUntil: (task) => ctx.waitUntil(task),
			},
			pages,
		);
	},
} satisfies ExportedHandler<Cloudflare.Env>;
