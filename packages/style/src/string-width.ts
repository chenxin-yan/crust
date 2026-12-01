let segmenter: Intl.Segmenter | undefined;
const nonPrintableAscii = /[^\u0020-\u007e]/;
// The `\p{…}` patterns are built on first use, which printable ASCII never reaches: V8 checks a
// regex literal's property escapes when it parses the script, about 4 M instructions on every Node start.
let zeroWidth: RegExp | undefined;
// Wide iff rendered with emoji presentation: default-emoji code points, or
// any Emoji code point forced emoji by VS16 (covers keycaps like "1\uFE0F\u20E3").
// Text-presentation pictographs (©, ☺) stay narrow.
let emoji: RegExp | undefined;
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

function isFullWidth(code: number): boolean {
	return (
		code >= 0x11_00 &&
		(code <= 0x11_5f ||
			code === 0x23_29 ||
			code === 0x23_2a ||
			(code >= 0x2e_80 && code <= 0xa4_cf && code !== 0x30_3f) ||
			(code >= 0xac_00 && code <= 0xd7_a3) ||
			(code >= 0xf9_00 && code <= 0xfa_ff) ||
			(code >= 0xfe_10 && code <= 0xfe_19) ||
			(code >= 0xfe_30 && code <= 0xfe_6f) ||
			(code >= 0xff_00 && code <= 0xff_60) ||
			(code >= 0xff_e0 && code <= 0xff_e6) ||
			// ponytail: coarse block spans (Tangut…Kana Extended, Enclosed Ideographic
			// Supplement) that treat interior unassigned gaps as wide, like the CJK
			// ranges above; generate from Unicode EastAsianWidth data if a
			// width-misalignment report lands on a code point inside these blocks.
			(code >= 0x1_6f_e0 && code <= 0x1_b2_fb) ||
			(code >= 0x1_f2_00 && code <= 0x1_f2_ff) ||
			(code >= 0x2_00_00 && code <= 0x3_ff_fd))
	);
}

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

/**
 * `text` without its escape sequences: the ones {@link stringWidth} measures as zero columns,
 * such as colors, hyperlinks, and character-set selection.
 *
 * @example
 * ```ts
 * stripAnsi("\u001B[31mred\u001B[39m"); // "red"
 * ```
 */
export function stripAnsi(text: string): string {
	return text.replaceAll(ansi, "");
}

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
	emoji ??= new RegExp(String.raw`\p{Emoji_Presentation}|\p{Emoji}\uFE0F`, "u");
	let width = 0;
	for (const { segment } of segmenter.segment(plain)) {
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
			width += isFullWidth(code) ? 2 : 1;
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
