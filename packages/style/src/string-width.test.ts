import { describe, expect, it } from "vite-plus/test";

import { widthCorpus } from "./string-width.corpus.ts";
import { stringWidth, stripAnsi } from "./string-width.ts";

describe("stringWidth", () => {
	// Tests run on Node, where stringWidth is the JS fallback.
	it("matches the corpus", () => {
		for (const [label, input, expected] of widthCorpus) {
			expect(stringWidth(input), label).toBe(expected);
		}
	});
});

describe("stripAnsi", () => {
	it.each([
		["a color", "\u001B[31mred\u001B[39m", "red"],
		["a hyperlink", "\u001B]8;;https://example.org\u001B\\link\u001B]8;;\u001B\\", "link"],
		["a hyperlink in C1 form", "\u009D8;;https://example.org\u009Clink\u009D8;;\u009C", "link"],
		// `node:util`'s stripper takes the `l` for the end of the sequence.
		["a character-set selection", "\u001B(0line\u001B(B", "line"],
		["plain text", "two\nlines", "two\nlines"],
	])("removes %s and keeps the text", (_label, input, expected) => {
		expect(stripAnsi(input)).toBe(expected);
	});
});
