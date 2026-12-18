import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";

const styleEntry = resolve(import.meta.dirname, "../dist/index.js");

const namedOnly = ["Invalid color input", "rebeccapurple", "256color", "8;;", "hyperlink URL"];

describe.each(["bun", "node"] as const)("shipped styles (%s)", (target) => {
	const entry = JSON.stringify(styleEntry);

	it.each([
		{ name: "named", imports: "{ bold, green }", call: 'green(bold("x"))', bytes: 1800, gzip: 900 },
		{
			name: "namespace pipe",
			imports: "* as s",
			call: 's.pipe(s.bold, s.green)("x")',
			bytes: 1900,
			gzip: 950,
		},
		{
			name: "configured",
			imports: "* as s",
			call: 's.createStyle({ output: process.stderr })(s.bold, s.green)("x")',
			bytes: 2200,
			gzip: 1050,
		},
		{
			name: "dynamic",
			imports: "* as s",
			call: 's.pipe(s.fg("#ff6600"), s.bg("#2563eb"))("x")',
			bytes: 7800,
			gzip: 3500,
		},
	])("keeps $name within its minified and gzip budgets", ({ name, imports, call, bytes, gzip }) => {
		const { text } = bundleBudget({
			name,
			source: `import ${imports} from ${entry}; console.log(${call});`,
			target,
			absent: [
				"Bun.stringWidth",
				"Intl.Segmenter",
				"Emoji_Presentation",
				...(name === "dynamic" ? ["8;;", "hyperlink URL"] : namedOnly),
			],
		});
		expect(Buffer.byteLength(text)).toBeLessThan(bytes);
		expect(gzipSync(text).length).toBeLessThan(gzip);
	});

	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("bundles link without color parsing or depth detection", () => {
		bundleBudget({
			name: "link",
			source: `import { link } from ${entry}; console.log(link("https://crustjs.com")("docs"));`,
			target,
			absent: ["Invalid color input", "rebeccapurple", "256color"],
		});
	});

	it("keeps pipes live and configured nested styles fixed across environment changes", () => {
		const { path } = bundleBudget({
			name: "nested binding",
			source: `import * as s from ${entry};
				process.env.FORCE_COLOR = "3";
				const live = s.pipe(s.bold, s.pipe(s.fg("red"), s.link("https://crustjs.com")));
				const fixed = s.createStyle()(live);
				const before = live("x");
				process.env.FORCE_COLOR = "0";
				console.log(JSON.stringify([before, live("x"), fixed("x")]));`,
			target,
		});
		const styled =
			"\u001b]8;;https://crustjs.com\u001b\\\u001b[38;2;255;0;0m\u001b[1mx\u001b[22m\u001b[39m\u001b]8;;\u001b\\";
		expect(execFileSync(target, [path], { encoding: "utf8", timeout: 10_000 }).trim()).toBe(
			JSON.stringify([styled, "x", styled]),
		);
	});
});
