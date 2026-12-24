import { describe, expect, it } from "vite-plus/test";

import { isUrl } from "../src/url.ts";

describe("isUrl", () => {
	it("accepts a URL and nothing that only looks like one", () => {
		expect(isUrl(new URL("https://example.com"))).toBe(true);
		expect(isUrl("https://example.com")).toBe(false);
		expect(isUrl({ href: "https://example.com", protocol: "https:" })).toBe(false);
		expect(isUrl(null)).toBe(false);
	});
});
