import { describe, expect, it } from "vite-plus/test";

import { requestJson } from "./http.ts";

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
});
