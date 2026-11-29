import { describe, expect, it } from "vite-plus/test";

import {
	assertSafeBinName,
	isScriptChoice,
	assertSafeIdentifier,
	bashCompgenWord,
	bashSingleQuote,
	fishSingleQuote,
	sanitizeFreeText,
	zshArgsDescription,
	zshDescribeField,
	zshOptionName,
} from "./escape.ts";

describe("assertSafeIdentifier", () => {
	it("accepts simple identifiers", () => {
		expect(assertSafeIdentifier("build", "command")).toBe("build");
		expect(assertSafeIdentifier("my-cli", "command")).toBe("my-cli");
		expect(assertSafeIdentifier("a.b.c", "command")).toBe("a.b.c");
		expect(assertSafeIdentifier("h", "short flag")).toBe("h");
	});

	it.each([
		["leading hyphen", "-flag"],
		["whitespace", "two words"],
		["single quote", "it's"],
		["newline", "a\nb"],
	])("rejects %s", (_label, value) => {
		expect(() => assertSafeIdentifier(value, "name")).toThrow(/invalid name/);
	});
});

describe("assertSafeBinName", () => {
	it("accepts simple binary names", () => {
		expect(assertSafeBinName("mycli")).toBe("mycli");
		expect(assertSafeBinName("my-cli")).toBe("my-cli");
		expect(assertSafeBinName("crust.bin")).toBe("crust.bin");
		expect(assertSafeBinName("my_cli")).toBe("my_cli");
		expect(assertSafeBinName("cli2")).toBe("cli2");
	});

	it.each([
		["empty", ""],
		["forward slash", "../pwn"],
		["leading hyphen", "-mycli"],
	])("rejects %s", (_label, value) => {
		expect(() => assertSafeBinName(value)).toThrow(/root command name/);
	});
});

describe("isScriptChoice", () => {
	it("holds realistic choice values", () => {
		for (const v of ["browser", "us-east-1", "node@20", "text/plain", "1.0.0", "a:b", "a+b"]) {
			expect(isScriptChoice(v)).toBe(true);
		}
	});

	it.each([
		["whitespace", "two words"],
		["single quote", "it's"],
		["backtick", "`whoami`"],
		["leading hyphen is treated as flag-ish", "-bad"],
	])("leaves %s to the CLI", (_label, value) => {
		expect(isScriptChoice(value)).toBe(false);
	});
});

describe("sanitizeFreeText", () => {
	it("strips controls but keeps ordinary printable text", () => {
		expect(sanitizeFreeText("hello world")).toBe("hello world");
		// Tabs are preserved (descriptions occasionally use them).
		expect(sanitizeFreeText("a\tb")).toBe("a\tb");
	});

	it("replaces NUL, CR, LF, and other C0/C1 controls with a space", () => {
		expect(sanitizeFreeText("a\nb")).toBe("a b");
		expect(sanitizeFreeText("a\rb\nc")).toBe("a b c");
		expect(sanitizeFreeText("a\0b")).toBe("a b");
		expect(sanitizeFreeText("a\u001bb")).toBe("a b"); // ESC
		expect(sanitizeFreeText("a\u007fb")).toBe("a b"); // DEL
	});
});

describe("bashSingleQuote", () => {
	it("close-and-reopens around embedded single quotes", () => {
		expect(bashSingleQuote("it's")).toBe(String.raw`'it'\''s'`);
	});
});

describe("zshArgsDescription / zshDescribeField", () => {
	it(String.raw`zshArgsDescription escapes [ ] : \ and drops newlines`, () => {
		expect(zshArgsDescription("a:b")).toBe(String.raw`a\:b`);
		expect(zshArgsDescription("a[b]c")).toBe(String.raw`a\[b\]c`);
		expect(zshArgsDescription(String.raw`a\b`)).toBe(String.raw`a\\b`);
		expect(zshArgsDescription("it's")).toBe("it's");
		expect(zshArgsDescription("a\nb")).toBe("a b");
	});

	it("zshDescribeField escapes the colon separator and backslash", () => {
		expect(zshDescribeField("a:b")).toBe(String.raw`a\:b`);
		expect(zshDescribeField(String.raw`a\b`)).toBe(String.raw`a\\b`);
		expect(zshDescribeField("a\nb")).toBe("a b");
	});
});

describe("fishSingleQuote", () => {
	it(String.raw`escapes \ before '`, () => {
		// Order matters: backslash must be doubled BEFORE single-quote
		// escaping, otherwise `\` introduced by the apostrophe escape
		// would itself get doubled.
		expect(fishSingleQuote("it's")).toBe(String.raw`'it\'s'`);
		expect(fishSingleQuote(String.raw`a\b`)).toBe(String.raw`'a\\b'`);
		expect(fishSingleQuote(String.raw`a\'b`)).toBe(String.raw`'a\\\'b'`);
	});
});

describe("bashCompgenWord", () => {
	it("backslash-escapes every character compgen would expand", () => {
		expect(bashCompgenWord("--dry-run")).toBe("--dry-run");
		expect(bashCompgenWord("-$")).toBe(String.raw`-\$`);
		expect(bashCompgenWord("-'")).toBe(String.raw`-\'`);
		expect(bashCompgenWord("-é")).toBe(String.raw`-\é`);
	});
});

describe("zshOptionName", () => {
	it("escapes what zsh quotes on the command line and the _arguments separators", () => {
		expect(zshOptionName("--dry-run")).toBe("--dry-run");
		expect(zshOptionName("-.")).toBe("-.");
		expect(zshOptionName("-$")).toBe(String.raw`-\$`);
		expect(zshOptionName("-:")).toBe(String.raw`-\:`);
		expect(zshOptionName("-+")).toBe(String.raw`-\+`);
	});
});
