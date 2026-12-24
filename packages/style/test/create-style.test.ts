import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
	bg,
	blue,
	bold,
	createStyle,
	dim,
	fg,
	green,
	link,
	pipe,
	red,
	underline,
	white,
} from "../src/index.ts";

const always = createStyle({ mode: "always" });
const never = createStyle({ mode: "never" });
const url = "https://crustjs.com";
const boldRed = "\u001b[31m\u001b[1mx\u001b[22m\u001b[39m";
const originalStdout = process.stdout.isTTY;
const originalStderr = process.stderr.isTTY;

beforeEach(() => {
	vi.stubEnv("NO_COLOR", undefined);
	vi.stubEnv("FORCE_COLOR", undefined);
	vi.stubEnv("COLORTERM", undefined);
	vi.stubEnv("TERM", "xterm-256color");
});
afterEach(() => {
	vi.unstubAllEnvs();
	Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: originalStdout });
	Object.defineProperty(process.stderr, "isTTY", { configurable: true, value: originalStderr });
});

describe("pipe", () => {
	it("composes reusable styles from left to right", () => {
		const first = pipe(
			(text) => `[${text}]`,
			(text) => `(${text})`,
		);
		const wrap = pipe(first, (text) => `<${text}>`);
		expect(wrap("a")).toBe("<([a])>");
		expect(wrap("b")).toBe("<([b])>");
		expect(never(first, bold)("c")).toBe("([c])");
	});

	it("combines named styles, colors and links", () => {
		vi.stubEnv("FORCE_COLOR", "3");
		const success = pipe(bold, green);
		const brand = fg("#ff6600");
		const badge = pipe(bold, white, bg("#2563eb"));
		const docs = pipe(underline, link(url));
		expect(success("Built")).toBe("\u001b[32m\u001b[1mBuilt\u001b[22m\u001b[39m");
		expect(brand("Crust")).toBe("\u001b[38;2;255;102;0mCrust\u001b[39m");
		expect(badge(" INFO ")).toBe(
			"\u001b[48;2;37;99;235m\u001b[37m\u001b[1m INFO \u001b[22m\u001b[39m\u001b[49m",
		);
		expect(docs("Docs")).toBe(
			"\u001b]8;;https://crustjs.com\u001b\\\u001b[4mDocs\u001b[24m\u001b]8;;\u001b\\",
		);
	});

	it("reopens an outer style after a matching inner close", () => {
		expect(always(blue, red)("a")).toBe("\u001b[31m\u001b[34ma\u001b[39m\u001b[31m\u001b[39m");
		expect(always(bold)`a ${always(dim)("b")} c`).toBe(
			"\u001b[1ma \u001b[2mb\u001b[22m\u001b[1m c\u001b[22m",
		);
	});

	it("keeps stored styles live, including dynamic color depth", () => {
		const captured = pipe(fg("#ff0000"), bold);
		vi.stubEnv("FORCE_COLOR", "3");
		expect(captured("x")).toBe("\u001b[1m\u001b[38;2;255;0;0mx\u001b[39m\u001b[22m");
		vi.stubEnv("FORCE_COLOR", "2");
		expect(captured("x")).toBe("\u001b[1m\u001b[38;5;196mx\u001b[39m\u001b[22m");
		vi.stubEnv("FORCE_COLOR", "0");
		expect(captured("x")).toBe("x");
	});
});

describe("createStyle", () => {
	it.each([true, false])("binds every nested built-in to stderr (TTY: %s), not stdout", (isTTY) => {
		Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: !isTTY });
		Object.defineProperty(process.stderr, "isTTY", { configurable: true, value: isTTY });
		const nested = pipe(pipe(bold, red), pipe(bg("#00ff88"), link(url)));
		const paint = createStyle({ output: process.stderr });
		const styled =
			"\u001b]8;;https://crustjs.com\u001b\\\u001b[48;5;48m\u001b[31m\u001b[1mx\u001b[22m\u001b[39m\u001b[49m\u001b]8;;\u001b\\";
		expect(paint(nested)("x")).toBe(isTTY ? styled : "x");
		expect(nested("x")).toBe(isTTY ? "x" : styled);
	});

	it("snapshots the injected output and environment before binding and never writes", () => {
		const output = { isTTY: true, write: vi.fn() };
		const paint = createStyle({ output });
		output.isTTY = false;
		vi.stubEnv("FORCE_COLOR", "0");
		expect(paint(pipe(fg("red"), bold))("x")).toBe(
			"\u001b[1m\u001b[38;5;196mx\u001b[39m\u001b[22m",
		);
		expect(output.write).not.toHaveBeenCalled();
	});

	it("respects NO_COLOR, TERM=dumb and FORCE_COLOR on the selected output", () => {
		const output = { isTTY: true };
		const error = pipe(bold, red);
		vi.stubEnv("NO_COLOR", "1");
		expect(createStyle({ output })(error)("x")).toBe("\u001b[1mx\u001b[22m");
		vi.stubEnv("NO_COLOR", "");
		expect(createStyle({ output })(error)("x")).toBe(boldRed);
		vi.stubEnv("TERM", "dumb");
		expect(createStyle({ output })(error)("x")).toBe("x");
		vi.stubEnv("FORCE_COLOR", "1");
		expect(createStyle({ output })(bg("#00ff88"))("x")).toBe("\u001b[106mx\u001b[49m");
		expect(never(error)("x")).toBe("x");
	});

	it("rebinds nested built-ins without changing user functions or the original", () => {
		vi.stubEnv("FORCE_COLOR", "0");
		const fixed = always(pipe(bold, red));
		const wrapped = pipe(fixed, (text) => green(text));
		expect(never(wrapped)("x")).toBe("x");
		expect(always(wrapped)("x")).toBe(boldRed);
		expect(wrapped("x")).toBe(boldRed);
	});

	it("binds named styles and nested pipes from a second module instance", async () => {
		vi.resetModules();
		const other = await import("../src/index.ts");
		expect(other.red).not.toBe(red);
		vi.stubEnv("FORCE_COLOR", "3");
		expect(never(other.red)("x")).toBe("x");
		vi.stubEnv("FORCE_COLOR", "0");
		expect(always(other.pipe(other.bold, other.red))("x")).toBe(boldRed);
	});

	it("snapshots tuple colors against later caller mutation", () => {
		const rgb: [number, number, number] = [51, 0, 0];
		const color = bg(rgb);
		rgb[0] = 0;
		expect(always(color)("x")).toBe("\u001b[48;2;51;0;0mx\u001b[49m");
	});
});
