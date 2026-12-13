import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";
import { widthCorpus } from "../src/string-width.corpus.ts";

function entryFor(target: "bun" | "node") {
	const url = execFileSync(
		target,
		["--input-type=module", "-e", 'console.log(import.meta.resolve("@crustjs/style"))'],
		{ cwd: import.meta.dirname, encoding: "utf8", timeout: 10_000 },
	);
	return fileURLToPath(url.trim());
}

const styleEntry = entryFor("bun");

it.each(["bun", "node"] as const)("ships only the %s width implementation", (target) => {
	const entry = target === "bun" ? styleEntry : entryFor(target);
	const { path } = bundleBudget({
		name: "terminal width",
		source: `import { stringWidth, table } from ${JSON.stringify(entry)};
			const inputs = ${JSON.stringify(widthCorpus.map(([, input]) => input))};
			console.log(JSON.stringify([inputs.map(stringWidth), table(["x"], [["表"]])]));`,
		target,
		absent: target === "bun" ? ["Intl.Segmenter", "Emoji_Presentation"] : ["Bun.stringWidth"],
	});
	const result = execFileSync(target, [path], { encoding: "utf8", timeout: 10_000 });
	expect(JSON.parse(result)).toEqual([
		widthCorpus.map(([, , expected]) => expected),
		"| x  |\n|----|\n| 表 |",
	]);
});

describe("bare colour exports", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundle without the chain engine or CSS colour names", () => {
		bundleBudget({
			name: "bold, cyan, dim",
			source: `import { bold, cyan, dim } from ${JSON.stringify(styleEntry)};\nconsole.log(bold("x"), cyan("x"), dim("x"));\n`,
			target: "bun",
			absent: [
				"crust.style.steps",
				"rebeccapurple",
				"brightMagenta",
				// Neither color depth detection nor `link()`'s closing sequence.
				"256color",
				"8;;",
			],
		});
	});
});

describe("link", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundles without chains, colour parsing or depth detection", () => {
		bundleBudget({
			name: "link",
			source: `import { link } from ${JSON.stringify(styleEntry)};\nconsole.log(link("docs", "https://crustjs.com"));\n`,
			target: "bun",
			absent: ["crust.style.steps", "rebeccapurple", "256color"],
		});
	});
});

describe("createPlainStyle", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundles without the chain engine or CSS colour names", () => {
		bundleBudget({
			name: "createPlainStyle",
			source: `import { createPlainStyle } from ${JSON.stringify(styleEntry)};\nconst s = createPlainStyle({ output: { isTTY: true } });\nconsole.log(s.bold(s.cyan("x")));\n`,
			target: "bun",
			absent: ["crust.style.steps", "rebeccapurple", "256color", "8;;"],
		});
	});
});
