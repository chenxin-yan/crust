import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { createStarRefresh } from "../src/components/landing/guide-trip";

it.each([
	{ response: 12_345, expected: "12.345" },
	{ response: null, expected: "419" },
	{ response: "offline", expected: "419" },
])(
	"requests the localized star count only on first use (response: $response)",
	async ({ response, expected }) => {
		const request = vi.fn<typeof fetch>();
		if (response === "offline") {
			request.mockRejectedValue(new TypeError("offline"));
		} else {
			request.mockResolvedValue(Response.json(response));
		}
		vi.stubGlobal("fetch", request);
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const { signal } = new AbortController();
		let count = "419";
		const refresh = createStarRefresh("es", signal, (value) => {
			count = value;
		});

		expect(request).not.toHaveBeenCalled();
		await refresh();
		expect(request).toHaveBeenCalledWith("/api/github-stars", { signal });
		expect(count).toBe(expected);
		await refresh();
		expect(request).toHaveBeenCalledTimes(1);
	},
);
