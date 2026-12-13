import { center, padEnd, padStart } from "./pad.ts";
import { stringWidth } from "./string-width.ts";

/**
 * Horizontal alignment for a table column.
 */
export type ColumnAlignment = "left" | "right" | "center";

/**
 * Options for {@link table}.
 */
export interface TableOptions {
	/**
	 * Per-column alignment. If fewer alignments than columns are provided,
	 * remaining columns default to `"left"`. If omitted, all columns are
	 * left-aligned.
	 */
	align?: ReadonlyArray<ColumnAlignment> | undefined;
	/**
	 * Draw `|` borders and a separator row under the headers. With `false`, columns are separated
	 * by two spaces and lines end without padding, like `docker ps`.
	 *
	 * @default true
	 */
	border?: boolean | undefined;
}

/**
 * Compute the maximum visible width for each column across headers and rows.
 */
function computeColumnWidths(
	headers: ReadonlyArray<string>,
	rows: ReadonlyArray<ReadonlyArray<string>>,
): Array<number> {
	const lines = [headers, ...rows];
	// Every index, not headers.map: a sparse headers array still has its columns.
	return Array.from({ length: headers.length }, (_, col) =>
		lines.reduce((width, row) => {
			const cell = row[col];
			return cell === undefined ? width : Math.max(width, stringWidth(cell));
		}, 0),
	);
}

/**
 * Align a cell value within the given width using the specified alignment.
 */
function alignCell(value: string, width: number, alignment: ColumnAlignment): string {
	switch (alignment) {
		case "right":
			return padStart(value, width);
		case "center":
			return center(value, width);
		default:
			return padEnd(value, width);
	}
}

/**
 * Format a single row of cells into a bordered row string.
 */
function formatRow(
	cells: ReadonlyArray<string>,
	columnWidths: ReadonlyArray<number>,
	alignments: ReadonlyArray<ColumnAlignment>,
): string {
	const formattedCells = columnWidths.map((width, col) => {
		const cell = cells[col] ?? "";
		const alignment = alignments[col] ?? "left";
		return ` ${alignCell(cell, width, alignment)} `;
	});

	return `|${formattedCells.join("|")}|`;
}

/** Separator row of `-` matching the column widths. */
function formatSeparator(columnWidths: ReadonlyArray<number>): string {
	const segments = columnWidths.map((width) => "-".repeat(width + 2));
	return `|${segments.join("|")}|`;
}

/**
 * Align cells by visible width, ignoring ANSI escapes. Headers set the column count;
 * extra cells are dropped. `border: false` also removes the separator row.
 */
export function table(
	headers: ReadonlyArray<string>,
	rows: ReadonlyArray<ReadonlyArray<string>>,
	options?: TableOptions,
): string {
	const alignments = options?.align ?? [];
	const columnWidths = computeColumnWidths(headers, rows);

	if (options?.border === false) {
		return [headers, ...rows]
			.map((row) =>
				columnWidths
					.map((width, col) => alignCell(row[col] ?? "", width, alignments[col] ?? "left"))
					.join("  ")
					.trimEnd(),
			)
			.join("\n");
	}

	const lines: Array<string> = [];

	lines.push(
		formatRow(headers, columnWidths, alignments),

		formatSeparator(columnWidths),
	);

	for (const row of rows) {
		lines.push(formatRow(row, columnWidths, alignments));
	}

	return lines.join("\n");
}
