import type { env as bindings } from "cloudflare:workers";
import { z } from "zod";

import { i18n } from "./locales";

const locale = z.enum(i18n.languages);
const page = z.string().max(150);
const docs = z.discriminatedUnion("event", [
	z.strictObject({
		event: z.literal("install_copy"),
		manager: z.enum(["npm", "pnpm", "yarn", "bun"]),
	}),
	z.strictObject({ event: z.literal("quick_start_click"), page }),
	z.strictObject({
		event: z.literal("outbound_click"),
		page,
		destination: z.enum(["github", "discord", "npm"]),
	}),
	z.strictObject({ event: z.literal("code_copy"), page }),
	z.strictObject({ event: z.literal("docs_feedback"), page, helpful: z.boolean() }),
	z.strictObject({
		event: z.literal("search_completed"),
		results: z.enum(["none", "one", "many"]),
	}),
	z.strictObject({ event: z.literal("search_result_selected") }),
]);
export type DocsEvent = z.infer<typeof docs>;

const payload = z.union([
	z.strictObject({ locale, action: docs }),
	z.strictObject({
		event: z.literal("command_finished"),
		command: z.enum(["build", "combine", "publish"]),
		version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
		outcome: z.enum(["completed", "failed"]),
		duration: z.enum(["<1s", "1-5s", "5-30s", "30s+"]),
	}),
]);

// Bound the actual input, including requests with no Content-Length.
async function readEvent(request: Request) {
	const reader = request.body?.getReader();
	if (!reader) {
		return null;
	}
	const bytes = new Uint8Array(512);
	let size = 0;
	for (;;) {
		const chunk = await reader.read();
		if (chunk.done) {
			const json = new TextDecoder().decode(bytes.subarray(0, size));
			return payload.safeParse(JSON.parse(json)).data;
		}
		if (chunk.value.length > bytes.length - size) {
			await reader.cancel();
			return null;
		}
		bytes.set(chunk.value, size);
		size += chunk.value.length;
	}
}

export async function collect(
	request: Request,
	env: typeof bindings,
	waitUntil: (task: Promise<unknown>) => void,
	pages: ReadonlySet<string>,
) {
	const token = env.POSTHOG_PROJECT_TOKEN;
	if (!token || request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1") {
		return new Response(null, { status: 204 });
	}

	if (
		request.headers.has("content-encoding") ||
		request.headers.get("content-type") !== "application/json"
	) {
		return new Response(null, { status: 400 });
	}

	const { success } = await env.TELEMETRY_LIMIT.limit({
		key: request.headers.get("cf-connecting-ip") ?? "unknown",
	});
	if (!success) {
		return new Response(null, { status: 429 });
	}

	const data = await readEvent(request).catch(() => null);
	if (!data) {
		return new Response(null, { status: 400 });
	}
	if (
		"action" in data &&
		"page" in data.action &&
		data.action.page !== "/" &&
		!pages.has(data.action.page)
	) {
		return new Response(null, { status: 400 });
	}

	const { event, ...properties } =
		"action" in data ? { ...data.action, locale: data.locale } : data;
	// Construct a fresh request, never proxy the incoming headers or body.
	waitUntil(
		fetch("https://us.i.posthog.com/i/v0/e/", {
			method: "POST",
			// The Worker's compatibility date supports manual, not error.
			redirect: "manual",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				api_key: token,
				distinct_id: crypto.randomUUID(),
				event,
				properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
			}),
		}).catch(() => undefined),
	);
	return new Response(null, { status: 204 });
}
