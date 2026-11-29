let segmenter: Intl.Segmenter | undefined;
const nonPrintableAscii = /[^\u0020-\u007e]/;
// Conjoining jamo medials/finals (and fillers) merge into the syllable before them.
const zeroWidth = /[\p{Cc}\p{Cf}\p{Mn}\p{Me}\u1160-\u11FF\uD7B0-\uD7FF]/u;
// Wide iff rendered with emoji presentation: default-emoji code points, or
// any Emoji code point forced emoji by VS16 (covers keycaps like "1\uFE0F\u20E3").
// Text-presentation pictographs (©, ☺) stay narrow.
const emoji = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F/u;
const regionalIndicator = /^[\u{1F1E6}-\u{1F1FF}]$/u;
// Escape sequences measure zero columns the way Bun's recognizer treats them,
// which node:util.stripVTControlCharacters does not: CSI runs through its final
// byte (colon SGR parameters included) or to the end of the string; OSC runs to
// BEL/ST, DCS/SOS/PM/APC to ST only, each else to the end of the string; nF and
// two-byte ESC sequences drop their trailing byte(s). CAN, SUB and C1 ST abort a sequence.
const ansi = /* @__PURE__ */ new RegExp(
	[
		String.raw`(?:\x1b\[|\x9b)[^\x1b\x18\x1a\x9c\x40-\x7e]*[\x40-\x7e\x18\x1a\x9c]?`,
		String.raw`(?:\x1b\]|\x9d)[^\x07\x1b\x18\x1a\x9c]*(?:\x07|\x1b\\|[\x18\x1a\x9c])?`,
		String.raw`(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[^\x1b\x18\x1a\x9c]*(?:\x1b\\|[\x18\x1a\x9c])?`,
		String.raw`\x1b[\x20-\x2f][^\x1b]?`,
		String.raw`\x1b[\x18\x1a\x9c\x30-\x7e]?`,
	].join("|"),
	"g",
);

// ponytail: coarse block spans (Tangut…Kana Extended, Enclosed Ideographic
// Supplement) that treat interior unassigned gaps as wide, like the CJK
// ranges before them; generate from Unicode EastAsianWidth data if a
// width-misalignment report lands on a code point inside these blocks.
const fullWidth =
	/[\u1100-\u115F\u2329\u232A\u2E80-\u303E\u3040-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{16FE0}-\u{1B2FB}\u{1F200}-\u{1F2FF}\u{20000}-\u{3FFFD}]/u;

/**
 * @internal JavaScript fallback for runtimes without a native width implementation.
 * Matches `Bun.stringWidth` for common terminal text (ASCII, ANSI, CJK, emoji,
 * combining marks); exotic clusters may measure differently.
 */
export function stringWidthJs(input: string): number {
	// Printable ASCII, raw or once ANSI is stripped, has one column per code unit;
	// controls and non-ASCII still need grapheme segmentation.
	if (!nonPrintableAscii.test(input)) {
		return input.length;
	}
	const plain = input.replaceAll(ansi, "");
	if (!nonPrintableAscii.test(plain)) {
		return plain.length;
	}
	segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
	let width = 0;
	for (const { segment } of segmenter.segment(plain)) {
		if (emoji.test(segment)) {
			// A lone regional indicator (no flag pair) renders in one column.
			width += regionalIndicator.test(segment) ? 1 : 2;
			continue;
		}
		// Width of the cluster's base: its first code point that is not a control,
		// format or nonspacing mark, so a prepended mark ("\u0600a") keeps the
		// base's column while spacing marks (Mc) and conjoined jamo add none.
		for (const character of segment) {
			if (zeroWidth.test(character)) {
				continue;
			}
			width += fullWidth.test(character) ? 2 : 1;
			break;
		}
	}
	return width;
}

/** Measure terminal columns, ignoring ANSI escapes. */
export function stringWidth(input: string): number {
	// Prefer Bun's native stringWidth when the Bun global is present; fall back
	// to the JS implementation on other runtimes.
	// The globalThis cast avoids a ReferenceError on runtimes without the Bun
	// global (Node) and keeps Bun types out of the portable package.
	// If a native split ever needs real tree-shaking, use package.json export
	// conditions ("bun" vs "default"), not runtime guards — guards always ship
	// the fallback in the bundle.
	// SAFETY: this only describes the optional Bun global; optional access preserves portability.
	const bun = (
		globalThis as {
			Bun?: {
				stringWidth(value: string, options?: { countAnsiEscapeCodes?: boolean }): number;
			};
		}
	).Bun;
	return bun?.stringWidth(input, { countAnsiEscapeCodes: false }) ?? stringWidthJs(input);
}
