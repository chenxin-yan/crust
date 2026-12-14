import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";
import { widthCorpus } from "../src/string-width.corpus.ts";

let cwd: string;

beforeAll(() => {
	// Resolve real export conditions outside the workspace, without Core or style installed.
	cwd = mkdtempSync(join(tmpdir(), "crust-format-"));
	const archive = join(cwd, "format.tgz");
	const dest = join(cwd, "node_modules/@crustjs/format");
	mkdirSync(dest, { recursive: true });
	execFileSync("pnpm", ["pack", "--ignore-scripts", "--out", archive], {
		cwd: join(import.meta.dirname, ".."),
		timeout: 30_000,
	});
	execFileSync("tar", ["-xzf", archive, "-C", dest, "--strip-components=1"], { timeout: 10_000 });
	writeFileSync(
		join(cwd, "consumer.mjs"),
		`
		import { stringWidth, table, truncate, wrap } from "@crustjs/format";
		const inputs = ${JSON.stringify(widthCorpus.map(([, input]) => input))};
		const link = "\\x1b]8;;url\\x07";
		const close = "\\x1b]8;;\\x07";
		console.log(JSON.stringify([
			inputs.map(stringWidth),
			table([{ x: "表" }], { columns: ["x"], border: true }),
			wrap("👩‍💻界e\\u0301", 1, { hard: true }),
			wrap(link + "a b" + close, 1),
			truncate("\\x1b[31m界abcd\\x1b[39m", 4, { ellipsis: ".." }),
		]));
	`,
	);
});

afterAll(() => rmSync(cwd, { recursive: true, force: true }));

describe.each(["bun", "node"] as const)("packed format on %s", (target) => {
	let entry: string;
	beforeAll(() => {
		const url = execFileSync(
			target,
			["--input-type=module", "-e", 'console.log(import.meta.resolve("@crustjs/format"))'],
			{ cwd, encoding: "utf8", timeout: 10_000 },
		);
		entry = fileURLToPath(url.trim());
	});

	it("measures the common corpus and lays out styled graphemes", () => {
		const result = execFileSync(target, ["consumer.mjs"], {
			cwd,
			encoding: "utf8",
			timeout: 10_000,
		});
		expect(JSON.parse(result)).toEqual([
			widthCorpus.map(([, , expected]) => expected),
			"| x  |\n|----|\n| 表 |",
			"👩‍💻\n界\ne\u0301",
			"\u001b]8;;url\u0007a\u001b]8;;\u0007\n\u001b]8;;url\u0007b\u001b]8;;\u0007",
			"\u001b[31m界\u001b[0m..",
		]);
	});

	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it.each(["stringWidth", "wrap", "truncate", "table"])(
		"ships only %s and its dependencies",
		(name) => {
			bundleBudget({
				name,
				source: `export { ${name} } from ${JSON.stringify(entry)};`,
				target,
				present: [target === "bun" ? "Bun.stringWidth" : "Emoji_Presentation"],
				absent: [
					target === "bun" ? "Emoji_Presentation" : "Bun.stringWidth",
					...(name === "stringWidth"
						? ["matchAll", "8;;", ...(target === "bun" ? ["Intl.Segmenter"] : [])]
						: []),
					...(name === "wrap" ? [] : ["hard:"]),
					...(name === "truncate" ? [] : ["ellipsis"]),
					...(name === "table" ? [] : [".columns"]),
				],
			});
		},
	);
});
