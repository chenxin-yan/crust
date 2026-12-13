import { ansi } from "./ansi.ts";
import { lines } from "./lines.ts";
import { center, padEnd, padStart } from "./pad.ts";
import { stringWidth } from "./string-width.ts";

type Cell = string | number | bigint | boolean | null | undefined;
type ScalarKey<Row> = {
	[Key in keyof Row & string]: Row[Key] extends Cell ? Key : never;
}[keyof Row & string];

type Column<Row> =
	| ScalarKey<Row>
	| {
			readonly header: string;
			readonly value: (row: Row) => Cell;
			readonly align?: "left" | "right" | "center";
	  };

/** Render explicit columns in order. Each cell can span multiple physical lines. */
export function table<Row>(
	rows: ReadonlyArray<Row>,
	options: { columns: ReadonlyArray<Column<Row>>; border?: boolean },
): string {
	const columns = options.columns.map((column) => {
		const key = typeof column === "string";
		const header = key ? column : column.header;
		const align = key ? "left" : column.align;
		const pad = align === "right" ? padStart : align === "center" ? center : padEnd;
		const cells = [lines(header)];
		for (const row of rows) {
			const value = key ? row[column] : column.value(row);
			cells.push(lines(String(value ?? "")));
		}
		let width = 0;
		for (const cell of cells) {
			for (const line of cell) {
				width = Math.max(width, stringWidth(line));
			}
		}
		return { cells, width, pad };
	});

	const output: Array<string> = [];
	for (let row = 0; row <= rows.length; row++) {
		const height = Math.max(...columns.map(({ cells }) => cells[row]?.length ?? 0));
		for (let line = 0; line < height; line++) {
			const parts = columns.map(({ cells, width, pad }) => pad(cells[row]?.[line] ?? "", width));
			// A blank continuation can contain only style or link controls after its padding.
			while (!options.border && parts.at(-1)?.replaceAll(ansi, "").trim() === "") {
				parts.pop();
			}
			output.push(options.border ? `| ${parts.join(" | ")} |` : parts.join("  ").trimEnd());
		}
		if (row === 0 && options.border) {
			output.push(`|${columns.map(({ width }) => "-".repeat(width + 2)).join("|")}|`);
		}
	}
	return output.join("\n");
}
