import { expect, it } from "vite-plus/test";

import { truncate, wrap } from "../src/index.ts";

it("keeps explicit breaks and long words, or splits them only in hard mode", () => {
	expect(wrap("one two three\r\n\na b\n", 4)).toBe("one\ntwo\nthree\n\na b\n");
	expect(wrap("one two three", 7)).toBe("one two\nthree");
	expect(wrap("one two three", 4, { hard: true })).toBe("one\ntwo\nthre\ne");
	expect(wrap("ab 界", 0, { hard: true })).toBe("a\nb\n界");
	expect(wrap("", 2)).toBe("");
	expect(wrap("a\tb c", 2)).toBe("a\tb\nc");
	expect(wrap("a \u001b[31m b", 4)).toBe("a \u001b[31m b\u001b[0m");
	expect(wrap("a b界c", 2, { hard: true })).toBe("a\nb\n界\nc");
});

it("clips only when needed, budgeting for the marker and never splitting it mid-cluster", () => {
	expect(truncate("abc", 3)).toBe("abc");
	expect(truncate("abc", 0)).toBe("");
	expect(truncate("abc", 1)).toBe("…");
	expect(truncate("abcdef", 4, { ellipsis: ".." })).toBe("ab..");
	expect(truncate("abc", 1, { ellipsis: "界" })).toBe("");
	expect(truncate("abc", 2, { ellipsis: "" })).toBe("ab");
});

it.each(["界", "👩‍💻", "👨‍👩‍👧‍👦", "🇨🇦", "👍🏽", "1️⃣"])("never splits %s", (cluster) => {
	expect(wrap(cluster + "a", 1, { hard: true })).toBe(cluster + "\na");
	expect(truncate(cluster + "ab", 2)).toBe("…");
	expect(truncate(cluster + "ab", 3)).toBe(cluster + "…");
});

it("segments through styling even when escapes occur inside the cluster", () => {
	expect(truncate("e\u001b[31m\u0301xx", 2)).toBe("e\u001b[31m\u0301\u001b[0m…");
	expect(wrap("👩\u001b[31m‍💻x\u001b[39m", 2, { hard: true })).toBe(
		"👩\u001b[31m‍💻\u001b[0m\n\u001b[31mx\u001b[39m",
	);
});

it("does not replay an obsolete overline reset after wrapping", () => {
	const on = "\u001b[53m";
	const off = "\u001b[55m";
	expect(wrap(on + "a" + off + on + "b c" + off, 2)).toBe(
		on + "a" + off + on + "b\u001b[0m\n" + on + "c" + off,
	);
});

it("isolates combined, nested and partially reset SGR, including color components of zero", () => {
	const color = "\u001b[38;2;0;1;2m";
	const text = "\u001b[1m" + color + "ab\u001b[22m cd\u001b[39m";
	expect(wrap(text, 2)).toBe(
		"\u001b[1m" + color + "ab\u001b[22m\u001b[0m\n" + color + "cd\u001b[39m",
	);
	expect(truncate(text, 5)).toBe(text);
	expect(truncate("\u001b[1;31mabc\u001b[0m", 2, { ellipsis: "\u001b[2m!\u001b[22m" })).toBe(
		"\u001b[1;31ma\u001b[0m\u001b[2m!\u001b[22m",
	);
});

it.each(["\u0007", "\u001b\\", "\u009c"])("keeps OSC 8 intact with terminator %j", (end) => {
	const open = "\u001b]8;id=a b;https://example.com" + end;
	const close = "\u001b]8;;" + end;
	const label = open + "ab cd" + close;
	expect(wrap(label, 2)).toBe(open + "ab" + close + "\n" + open + "cd" + close);
	expect(truncate(label, 3)).toBe(open + "ab" + close + "…");
});
