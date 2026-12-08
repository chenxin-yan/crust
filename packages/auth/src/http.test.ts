import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { NetworkError, ResponseTooLargeError } from "./errors.ts";
import { MAX_RESPONSE_BYTES, requestJson, unsentRequests } from "./http.ts";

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
			if (!(error instanceof NetworkError)) {
				throw error;
			}
			expect(unsentRequests.has(error)).toBe(false);
		},
	);

	it.each([
		["own", (code: unknown) => ({ code }), true],
		["cause's", (code: unknown) => ({ cause: { code } }), true],
		["own non-string", () => ({ code: ["ECONNREFUSED"] }), false],
		["cause's non-string", () => ({ cause: { code: ["ECONNREFUSED"] } }), false],
	])(
		"marks a connect failure unsent only for a string code: %s code",
		async (_name, fields, unsent) => {
			vi.stubGlobal("fetch", async () => {
				throw Object.assign(new TypeError("fetch failed"), fields("ECONNREFUSED"));
			});
			const error = await requestJson(
				globalThis.fetch,
				"https://as.example/token",
				{ method: "GET" },
				{},
			).catch((error_: unknown) => error_);
			expect(error).toBeInstanceOf(NetworkError);
			if (!(error instanceof NetworkError)) {
				throw error;
			}
			expect(unsentRequests.has(error)).toBe(unsent);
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

	it("charges the cap with the bytes it keeps, whatever a chunk's byteLength reports", async () => {
		const chunk = new Uint8Array(MAX_RESPONSE_BYTES * 2);
		let reads = 0;
		Object.defineProperty(chunk, "byteLength", {
			get: () => {
				reads += 1;
				return reads === 1 ? 1 : MAX_RESPONSE_BYTES * 2;
			},
		});
		const body = new ReadableStream({
			start(controller) {
				controller.enqueue(chunk);
				controller.close();
			},
		});
		await expect(
			requestJson(
				async () => new Response(body),
				"https://as.example/token",
				{ method: "GET" },
				{},
			),
		).rejects.toBeInstanceOf(ResponseTooLargeError);
	});

	it.each([
		["that is not bytes", "x", NetworkError],
		["past the cap", new Uint8Array(MAX_RESPONSE_BYTES + 1), ResponseTooLargeError],
	])(
		"refuses a chunk %s without waiting for the body's cancellation",
		async (_name, chunk, expected) => {
			// One branch of a teed stream settles its cancel only once the other is cancelled too.
			const [body] = new ReadableStream({
				start(controller) {
					controller.enqueue(chunk);
				},
			}).tee();
			await expect(
				requestJson(
					async () => new Response(body),
					"https://as.example/token",
					{ method: "GET" },
					{},
				),
			).rejects.toBeInstanceOf(expected);
		},
	);

	it("leaves a read body unlocked for a custom fetch that keeps its response", async () => {
		const response = new Response("{}");
		await expect(
			requestJson(async () => response, "https://as.example/token", { method: "GET" }, {}),
		).resolves.toMatchObject({ status: 200, body: {} });
		expect(response.body?.locked).toBe(false);
	});

	it.each([
		["a failing body", (c: ReadableStreamDefaultController) => c.error(new Error("broken"))],
		["a refused body", (c: ReadableStreamDefaultController) => c.enqueue("text")],
	])("leaves %s unlocked for a custom fetch that keeps its response", async (_name, start) => {
		const response = new Response(new ReadableStream({ start }));
		await expect(
			requestJson(async () => response, "https://as.example/token", { method: "GET" }, {}),
		).rejects.toBeInstanceOf(NetworkError);
		expect(response.body?.locked).toBe(false);
	});
});
