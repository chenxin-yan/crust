import { expect, it } from "vite-plus/test";

import { widthCorpus } from "./string-width.corpus.ts";
import { stringWidth } from "./string-width.ts";

it("stringWidth matches the corpus on the JavaScript fallback", () => {
	for (const [label, input, expected] of widthCorpus) {
		expect(stringWidth(input), label).toBe(expected);
	}
});
