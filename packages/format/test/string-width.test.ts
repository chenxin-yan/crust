import { expect, it } from "vite-plus/test";

import { stringWidth } from "../src/string-width.ts";
import { widthCorpus } from "./fixtures/string-width.corpus.ts";

it("stringWidth matches the corpus on the JavaScript fallback", () => {
	for (const [label, input, expected] of widthCorpus) {
		expect(stringWidth(input), label).toBe(expected);
	}
});
