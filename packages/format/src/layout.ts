import { ansi } from "./ansi.ts";
import { graphemes } from "./graphemes.ts";
import { lines } from "./lines.ts";
import { stringWidth } from "./string-width.ts";

// Segment the visible text first: a style change can occur inside a single grapheme.
function* clusters(text: string) {
	const escapes = text.matchAll(ansi);
	let next = escapes.next();
	let start = 0;
	let offset = 0;
	for (const { segment, index } of graphemes(text.replaceAll(ansi, ""))) {
		const end = index + segment.length;
		while (!next.done && next.value.index < end + offset) {
			offset += next.value[0].length;
			next = escapes.next();
		}
		yield { segment, raw: text.slice(start, end + offset) };
		start = end + offset;
	}
	if (start < text.length) {
		yield { segment: "", raw: text.slice(start) };
	}
}

function prefix(text: string, width: number): string {
	let result = "";
	for (const { segment, raw } of clusters(text)) {
		width -= stringWidth(segment);
		if (width < 0) {
			break;
		}
		result += raw;
	}
	return lines(result).join("\n");
}

/** Clip to visible columns, counting the ellipsis only when the text overflows. */
export function truncate(
	text: string,
	width: number,
	{ ellipsis = "…" }: { ellipsis?: string } = {},
): string {
	if (stringWidth(text) <= width) {
		return lines(text).join("\n");
	}
	const remaining = width - stringWidth(ellipsis);
	return remaining < 0
		? prefix(ellipsis, width)
		: prefix(text, remaining) + lines(ellipsis).join("\n");
}

/** Wrap at spaces, preserving line breaks. Hard wrapping splits long words between graphemes. */
export function wrap(
	text: string,
	width: number,
	{ hard = false }: { hard?: boolean } = {},
): string {
	let output = "";
	let column = 0;
	let gap = "";
	let word = "";
	let size = 0;
	function flush(): void {
		const space = stringWidth(gap);
		if (gap && column + space + size > width) {
			// Drop only the whitespace. A reset before the space still belongs to this line.
			output += (gap.match(ansi) ?? []).join("");
			if (column && size) {
				output += "\n";
				column = 0;
			}
		} else {
			output += gap;
			column += space;
		}
		output += word;
		column += size;
		word = gap = "";
		size = 0;
	}
	for (const { segment, raw } of clusters(text)) {
		if (segment.endsWith("\n")) {
			flush();
			output += raw;
			column = 0;
			continue;
		}
		if (segment === " " || segment === "\t") {
			if (word) {
				flush();
			}
			gap += raw;
			continue;
		}
		const length = stringWidth(segment);
		if (hard && size && length && size + length > width) {
			flush();
			output += "\n";
			column = 0;
		}
		word += raw;
		size += length;
	}
	flush();
	return lines(output).join("\n");
}
