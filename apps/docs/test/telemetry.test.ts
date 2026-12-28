import { afterEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { track } from "../src/lib/analytics";
import { collect } from "../src/lib/collector";

const origin = "https://crustjs.com";
const pages = new Set(["/docs"]);
const feedback = { locale: "ja", action: { event: "docs_feedback", helpful: true, page: "/docs" } };
const command = {
	event: "command_finished",
	version: "0.15.1",
	command: "build",
	os: "darwin",
	duration_ms: 1842,
	outcome: "completed",
};

const waitUntil = vi.fn();

function receive(
	data: unknown,
	token = "test",
	success = true,
	headers: Record<string, string> = {},
) {
	const body = typeof data === "string" ? data : JSON.stringify(data);
	const request = new Request(origin + "/api/telemetry", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"cf-connecting-ip": "192.0.2.1",
			cookie: "user=secret",
			...headers,
		},
		body,
	});
	return collect(request, { token, allow: async () => success, waitUntil }, pages);
}

afterEach(() => vi.unstubAllGlobals());

it("sends one new, unlinked US event per accepted request without browser metadata", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	await receive(feedback);
	await receive({ ...command, runtime: "node", artifact: "binary" });
	expect(waitUntil).toHaveBeenCalledWith(expect.any(Promise));
	const events = send.mock.calls.map(([url, init]) => {
		expect(url).toBe("https://us.i.posthog.com/i/v0/e/");
		expect(init?.redirect).toBe("manual");
		expect(init?.headers).toEqual({ "content-type": "application/json" });
		return z.looseObject({ distinct_id: z.uuid() }).parse(JSON.parse(z.string().parse(init?.body)));
	});
	const privacy = { $process_person_profile: false, $geoip_disable: true };
	expect(events).toEqual([
		{
			api_key: "test",
			distinct_id: expect.any(String),
			event: "docs_feedback",
			properties: { ...privacy, helpful: true, locale: "ja", page: "/docs" },
		},
		{
			api_key: "test",
			distinct_id: expect.any(String),
			event: "command_finished",
			properties: {
				...privacy,
				version: "0.15.1",
				command: "build",
				os: "darwin",
				runtime: "node",
				artifact: "binary",
				duration_ms: 1842,
				outcome: "completed",
			},
		},
	]);
	expect(events[0].distinct_id).not.toBe(events[1].distinct_id);
});

it("accepts cancellations before planning and distinguishes install copies and the star link", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const invite = {
		event: "outbound_click",
		page: "/",
		destination: "github",
		placement: "star_invite",
	};
	const copy = { event: "install_copy", manager: "npm" };
	const actions = [invite, { ...copy, placement: "hero" }, { ...copy, placement: "tabs" }];
	await receive({ ...command, outcome: "cancelled" });
	for (const action of actions) {
		await receive({ locale: "en", action });
	}
	expect(send).toHaveBeenCalledTimes(4);
	expect(send.mock.calls[0]?.[1]?.body).toContain('"outcome":"cancelled"');
	for (const [index, action] of actions.entries()) {
		expect(send.mock.calls[index + 1]?.[1]?.body).toContain(`"placement":"${action.placement}"`);
	}
});

it("drops unknown fields, private paths, oversized bodies and disabled or throttled events", async () => {
	const send = vi.fn();
	vi.stubGlobal("fetch", send);
	for (const data of [
		{ ...command, argv: ["secret"] },
		{ ...command, os: "linux-x64" },
		{ ...command, duration: "1-5s" },
		{ ...command, duration_ms: "123" },
		{ ...command, duration_ms: -1 },
		{ ...command, duration_ms: 0.5 },
		{ ...command, artifact: "binary" },
		{ ...command, runtime: "node" },
		{ ...command, runtime: "bun", artifact: "private-path" },
		{ ...command, command: "publish", runtime: "bun", artifact: "package" },
		{ locale: "en", action: { event: "install_copy", manager: "bun", placement: "private" } },
		{
			locale: "en",
			action: { event: "outbound_click", page: "/", destination: "npm", placement: "star_invite" },
		},
		{ ...command, version: "0.1.2-private" },
		{ ...command, command: "telemetry" },
		{ ...feedback, action: { ...feedback.action, page: "/docs?token=secret" } },
		{ ...feedback, action: { event: "search_completed", results: "many", query: "secret" } },
		JSON.stringify(feedback) + " ".repeat(512),
	]) {
		expect((await receive(data)).status).toBe(400);
	}
	expect((await receive(command, "")).status).toBe(204);
	expect((await receive(feedback, "test", false)).status).toBe(429);
	expect(send).not.toHaveBeenCalled();
});

it.each(["Sec-GPC", "DNT"])(
	"honors %s before rate limiting even without a browser property",
	async (header) => {
		const send = vi.fn();
		vi.stubGlobal("fetch", send);
		expect((await receive(feedback, "test", false, { [header]: "1" })).status).toBe(204);
		expect((await receive(feedback, "test", false, { [header]: "0" })).status).toBe(429);
		expect(send).not.toHaveBeenCalled();
	},
);

it("omits the browser URL, cookies and search text and respects browser privacy signals", () => {
	const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
	vi.stubGlobal("fetch", send);
	vi.stubGlobal("location", new URL(origin + "/es/docs?key=secret"));
	vi.stubGlobal("navigator", {});
	const search = { event: "search_completed", results: "none" } as const;
	track(search);
	expect(send).toHaveBeenCalledWith(
		"/api/telemetry",
		expect.objectContaining({
			credentials: "omit",
			referrerPolicy: "no-referrer",
			body: JSON.stringify({ locale: "es", action: search }),
		}),
	);
	vi.stubGlobal("navigator", { doNotTrack: "1" });
	track(search);
	vi.stubGlobal("navigator", { globalPrivacyControl: true });
	track(search);
	vi.stubGlobal("navigator", {});
	vi.stubGlobal("location", new URL("https://preview.example/"));
	track(search);
	expect(send).toHaveBeenCalledTimes(1);
});
