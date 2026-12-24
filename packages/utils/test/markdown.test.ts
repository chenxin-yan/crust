import { describe, expect, it } from "vite-plus/test";

import { markdownCodeBlock, markdownCodeSpan } from "../src/markdown.ts";

describe("markdownCodeSpan", () => {
	it("fences text with one backtick more than its longest run of them", () => {
		expect(markdownCodeSpan("--out")).toBe("`--out`");
		expect(markdownCodeSpan("a`b")).toBe("``a`b``");
		expect(markdownCodeSpan("c``d")).toBe("```c``d```");
	});

	it("pads text that CommonMark would otherwise misread at its ends", () => {
		expect(markdownCodeSpan("`a")).toBe("`` `a ``");
		expect(markdownCodeSpan("a`")).toBe("`` a` ``");
		expect(markdownCodeSpan(" a ")).toBe("`  a  `");
		expect(markdownCodeSpan(" a")).toBe("` a`");
		expect(markdownCodeSpan(" ")).toBe("` `");
	});
});

describe("markdownCodeBlock", () => {
	it("fences lines with three backticks, or one more than their longest run of them", () => {
		expect(markdownCodeBlock("# bash\nsource x")).toBe("```\n# bash\nsource x\n```");
		expect(markdownCodeBlock("echo ```")).toBe("````\necho ```\n````");
	});

	it("fences a body with more runs of backticks than a call takes arguments", () => {
		expect(markdownCodeBlock("`x".repeat(200_000))).toHaveLength(400_008);
	});
});
