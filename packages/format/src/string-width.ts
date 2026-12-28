import { ansi } from "./ansi.ts";
import { graphemes } from "./graphemes.ts";
import { packedWide } from "./wide.generated.ts";

const nonPrintableAscii = /[^\u0020-\u007e]/;
// The `\p{…}` patterns are built on first use, which printable ASCII never reaches: V8 checks a
// regex literal's property escapes when it parses the script, about 4 M instructions on every Node start.
let zeroWidth: RegExp | undefined;
let wide: RegExp | undefined;
// Wide iff rendered with emoji presentation: default-emoji code points, or
// any Emoji code point forced emoji by VS16 (covers keycaps like "1\uFE0F\u20E3").
// Text-presentation pictographs (©, ☺) stay narrow.
let emoji: RegExp | undefined;

function isZeroWidth(code: number): boolean {
	return (
		(zeroWidth ??= new RegExp(String.raw`[\p{Cc}\p{Cf}\p{Mn}\p{Me}]`, "u")).test(
			String.fromCodePoint(code),
		) ||
		// Conjoining jamo medials/finals (and fillers) merge into the syllable before them.
		(code >= 0x11_60 && code <= 0x11_ff) ||
		(code >= 0xd7_b0 && code <= 0xd7_ff)
	);
}

/** The generated table as a character class. */
function wideClass(): string {
	let code = 0;
	const advance = (distance: string) => {
		code += Number.parseInt(distance, 36);
		return String.fromCodePoint(code);
	};
	const ranges = packedWide.split(" ").map((range) => range.split("-").map(advance).join("-"));
	return `[${ranges.join("")}]`;
}

/** Measure terminal columns, ignoring ANSI escapes. */
export function stringWidth(input: string): number {
	// Printable ASCII, raw or once ANSI is stripped, has one column per code unit;
	// controls and non-ASCII still need grapheme segmentation.
	if (!nonPrintableAscii.test(input)) {
		return input.length;
	}
	const plain = input.replaceAll(ansi, "");
	if (!nonPrintableAscii.test(plain)) {
		return plain.length;
	}
	wide ??= new RegExp(wideClass(), "u");
	emoji ??= new RegExp(String.raw`\p{Emoji_Presentation}|\p{Emoji}\uFE0F`, "u");
	let width = 0;
	for (const { segment } of graphemes(plain)) {
		if (emoji.test(segment)) {
			// A lone regional indicator (no flag pair) renders in one column.
			// oxlint-disable-next-line typescript/no-non-null-assertion -- a grapheme segment is never empty, so it has a first code point; the checked alternative, a regex over the segment, measures about 23% slower on CJK text.
			const code = segment.codePointAt(0)!;
			width += segment.length === 2 && code >= 0x1_f1_e6 && code <= 0x1_f1_ff ? 1 : 2;
			continue;
		}
		// Width of the cluster's base: its first code point that is not a control,
		// format or nonspacing mark, so a prepended mark ("\u0600a") keeps the
		// base's column while spacing marks (Mc) and conjoined jamo add none.
		for (const character of segment) {
			// oxlint-disable-next-line typescript/no-non-null-assertion -- `for…of` over a string yields whole code points, so each has a first one; the checked alternative, a regex over the segment, measures about 23% slower on CJK text.
			const code = character.codePointAt(0)!;
			if (isZeroWidth(code)) {
				continue;
			}
			width += wide.test(character) ? 2 : 1;
			break;
		}
	}
	return width;
}
