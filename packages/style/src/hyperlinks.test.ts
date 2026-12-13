import { describe, expect, it } from "vite-plus/test";

import { createStyle, link } from "./index.ts";

const always = createStyle({ mode: "always" });
const docs = link("https://crustjs.com");

describe("link", () => {
	it("supports the id parameter", () => {
		expect(always(link("https://crustjs.com/docs", { id: "docs-link" }))("docs")).toBe(
			"\u001b]8;id=docs-link;https://crustjs.com/docs\u001b\\docs\u001b]8;;\u001b\\",
		);
	});

	it("reopens the exact URL after a nested link, including literal replacement patterns", () => {
		const outer = always(link("https://example.com/$&"));
		expect(outer(`a${always(docs)("b")}c`)).toBe(
			"\u001b]8;;https://example.com/$&\u001b\\a\u001b]8;;https://crustjs.com\u001b\\b\u001b]8;;\u001b\\\u001b]8;;https://example.com/$&\u001b\\c\u001b]8;;\u001b\\",
		);
	});

	it("emits hyperlinks in auto mode even when NO_COLOR is set", () => {
		const paint = createStyle({
			output: { isTTY: true },
			overrides: { noColor: "1", forceColor: undefined, term: "xterm-256color" },
		});
		expect(paint(docs)("Crust")).toBe(
			"\u001b]8;;https://crustjs.com\u001b\\Crust\u001b]8;;\u001b\\",
		);
	});
});

describe("link error messages", () => {
	it("link rejects URLs with spaces and echoes the URL", () => {
		expect(() => link("https://example.com/with space")).toThrow(
			'Invalid hyperlink URL: "https://example.com/with space" must contain only printable ASCII characters without spaces.',
		);
	});

	it("link rejects non-printable IDs and echoes the value", () => {
		expect(() => link("https://example.com", { id: "bad\u0000id" })).toThrow(
			String.raw`Invalid hyperlink id: "bad\u0000id" must contain only printable ASCII characters.`,
		);
	});

	it("link rejects ID with reserved char (no echo, message names char)", () => {
		// The reserved-char message is intentionally short — the constraint
		// (`":"` and `";"` are reserved by OSC 8) is the actionable part.
		expect(() => link("https://example.com", { id: "has;reserved" })).toThrow(
			'":" and ";" are reserved by the OSC 8 format.',
		);
	});
});

describe("link validates URLs even when hyperlinks are suppressed", () => {
	it("throws on bad URL with hyperlinks disabled (mode='never')", () => {
		const s = createStyle({ mode: "never" });
		expect(() => s(link("https://example.com/with space"))).toThrow(/Invalid hyperlink URL/);
	});
});
