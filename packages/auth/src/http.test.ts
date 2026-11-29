import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { NetworkError } from "./errors.ts";
import { requestJson, unsentRequests } from "./http.ts";

afterEach(() => {
	vi.unstubAllGlobals();
});

const throwing = () => {
	throw new Error("SENTINEL_SECRET");
};

const respond = (text: string) => async () => new Response(text, { status: 200 });

describe("requestJson", () => {
	it("keeps a body whose ignored fields JSON.parse reads but no copy could: deep nesting and overflow", async () => {
		const depth = 100_000;
		const deep = `{"access_token":"AT1","ext":${"[".repeat(depth)}${"]".repeat(depth)}}`;
		await expect(
			requestJson(respond(deep), "https://as.example/token", { method: "GET" }, {}),
		).resolves.toMatchObject({ status: 200, body: { access_token: "AT1" } });
		await expect(
			requestJson(
				respond(`{"access_token":"AT1","ext":1e400}`),
				"https://as.example/token",
				{ method: "GET" },
				{},
			),
		).resolves.toMatchObject({ status: 200, body: { access_token: "AT1" } });
	});

	it.each([
		[
			"cause's code",
			() => ({
				code: "ECONNRESET",
				cause: {
					get code() {
						return throwing();
					},
				},
			}),
		],
		[
			"own code",
			() => ({
				get code() {
					return throwing();
				},
			}),
		],
	])(
		"turns a transport error whose %s throws into an unclassified NetworkError",
		async (_name, fields) => {
			vi.stubGlobal("fetch", async () => {
				throw Object.defineProperties(
					new TypeError("fetch failed"),
					Object.getOwnPropertyDescriptors(fields()),
				);
			});
			const error = await requestJson(
				globalThis.fetch,
				"https://as.example/token",
				{ method: "GET" },
				{},
			).catch((error_: unknown) => error_);
			expect(error).toBeInstanceOf(NetworkError);
			expect(unsentRequests.has(error as NetworkError)).toBe(false);
		},
	);

	it("refuses a custom fetch's body stream of anything but bytes, before reading it all", async () => {
		const endless = new ReadableStream({
			pull(controller) {
				controller.enqueue("x");
			},
		});
		await expect(
			requestJson(
				async () => new Response(endless),
				"https://as.example/token",
				{ method: "GET" },
				{},
			),
		).rejects.toBeInstanceOf(NetworkError);
	});
});
