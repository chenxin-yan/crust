import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/test/support/perf-budget.ts";

const entry = JSON.stringify(resolve(import.meta.dirname, "../dist/index.js"));
const layout = ["FORCE_COLOR", "Intl.Segmenter", "Bun.stringWidth"];
const json = "JSON.stringify({level:";

it.each([
	{
		sink: "console.log",
		absent: [...layout, "crustjs.terminal.live-frame", "[Circular]", json],
		present: [],
		bytes: 650,
		gzip: 425,
	},
	{ sink: "jsonLines()", absent: layout, present: [json], bytes: 3600, gzip: 1700 },
	{
		sink: "text()",
		absent: [json, "rebeccapurple"],
		present: ["FORCE_COLOR"],
		bytes: 22_000,
		gzip: 9500,
	},
])("ships only the code needed for $sink", ({ sink, absent, present, bytes, gzip }) => {
	const { text } = bundleBudget({
		name: `logger with ${sink}`,
		source: `import { createLogger, jsonLines, text } from ${entry};\ncreateLogger({ sink: ${sink} }).info("Listening", { port: 3000 });`,
		target: "node",
		absent,
		present,
	});
	expect(Buffer.byteLength(text)).toBeLessThan(bytes);
	expect(gzipSync(text).length).toBeLessThan(gzip);
});
