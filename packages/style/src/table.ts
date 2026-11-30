// ────────────────────────────────────────────────────────────────────────────
// Tables — Column-aligned table rendering with visible width
// ────────────────────────────────────────────────────────────────────────────

import { center, padEnd, padStart } from "./pad.ts";
import { stringWidth } from "./string-width.ts";

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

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

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

/**
 * Compute the maximum visible width for each column across headers and rows.
 */
function computeColumnWidths(
	headers: ReadonlyArray<string>,
	rows: ReadonlyArray<ReadonlyArray<string>>,
): Array<number> {
	const columnCount = headers.length;
	const widths = Array<number>(columnCount).fill(0);

	for (const row of [headers, ...rows]) {
		for (let col = 0; col < columnCount; col++) {
			const cell = row[col];
			if (cell !== undefined) {
				widths[col] = Math.max(widths[col]!, stringWidth(cell));
			}
		}
	}

	return widths;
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

// ────────────────────────────────────────────────────────────────────────────
// Table
// ────────────────────────────────────────────────────────────────────────────

/**
 * Format tabular data as an aligned table string.
 *
 * The table includes a header row, a separator row, and data rows; `border: false` drops the
 * borders and the separator row.
 * Headers define the column count; row cells beyond the last header are dropped.
 * Column widths are computed from the visible width of all cell content
 * (ANSI escape sequences are excluded from width calculations), so styled
 * cell values align correctly.
 *
 * Inputs are only read, so readonly arrays (e.g. `as const` data) are accepted.
 *
 * @param headers - The header row cells.
 * @param rows - The data rows (each row is an array of cell strings).
 * @param options - Formatting options.
 * @returns The formatted table as a single string.
 *
 * @example
 * ```ts
 * table(
 *   ["Name", "Age"],
 *   [
 *     ["Alice", "30"],
 *     ["Bob", "25"],
 *   ],
 * );
 * // "| Name  | Age |"
 * // "|-------|-----|"
 * // "| Alice | 30  |"
 * // "| Bob   | 25  |"
 * ```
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

	// Header row
	lines.push(
		formatRow(headers, columnWidths, alignments),

		// Separator row
		formatSeparator(columnWidths),
	);

	// Data rows
	for (const row of rows) {
		lines.push(formatRow(row, columnWidths, alignments));
	}

	return lines.join("\n");
}
