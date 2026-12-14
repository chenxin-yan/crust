import { resolveColorCapability, resolveModifierCapability } from "./capability.ts";
import { applyStyle, styleFn } from "./style-engine.ts";
import type { PlainStyleFn } from "./types.ts";

function modifier(open: number, close: number): PlainStyleFn {
	const pair = { open: `\u001b[${open}m`, close: `\u001b[${close}m` };
	return styleFn((text, fixed) =>
		(fixed?.modifiers ?? resolveModifierCapability()) ? applyStyle(text, pair) : text,
	);
}

function color(open: number, close: number): PlainStyleFn {
	const pair = { open: `\u001b[${open}m`, close: `\u001b[${close}m` };
	return styleFn((text, fixed) =>
		(fixed?.colors ?? resolveColorCapability()) ? applyStyle(text, pair) : text,
	);
}

export const black: PlainStyleFn = /* @__PURE__ */ color(30, 39);
export const red: PlainStyleFn = /* @__PURE__ */ color(31, 39);
export const green: PlainStyleFn = /* @__PURE__ */ color(32, 39);
export const yellow: PlainStyleFn = /* @__PURE__ */ color(33, 39);
export const blue: PlainStyleFn = /* @__PURE__ */ color(34, 39);
export const magenta: PlainStyleFn = /* @__PURE__ */ color(35, 39);
export const cyan: PlainStyleFn = /* @__PURE__ */ color(36, 39);
export const white: PlainStyleFn = /* @__PURE__ */ color(37, 39);
export const gray: PlainStyleFn = /* @__PURE__ */ color(90, 39);
export const brightRed: PlainStyleFn = /* @__PURE__ */ color(91, 39);
export const brightGreen: PlainStyleFn = /* @__PURE__ */ color(92, 39);
export const brightYellow: PlainStyleFn = /* @__PURE__ */ color(93, 39);
export const brightBlue: PlainStyleFn = /* @__PURE__ */ color(94, 39);
export const brightMagenta: PlainStyleFn = /* @__PURE__ */ color(95, 39);
export const brightCyan: PlainStyleFn = /* @__PURE__ */ color(96, 39);
export const brightWhite: PlainStyleFn = /* @__PURE__ */ color(97, 39);
export const bgBlack: PlainStyleFn = /* @__PURE__ */ color(40, 49);
export const bgRed: PlainStyleFn = /* @__PURE__ */ color(41, 49);
export const bgGreen: PlainStyleFn = /* @__PURE__ */ color(42, 49);
export const bgYellow: PlainStyleFn = /* @__PURE__ */ color(43, 49);
export const bgBlue: PlainStyleFn = /* @__PURE__ */ color(44, 49);
export const bgMagenta: PlainStyleFn = /* @__PURE__ */ color(45, 49);
export const bgCyan: PlainStyleFn = /* @__PURE__ */ color(46, 49);
export const bgWhite: PlainStyleFn = /* @__PURE__ */ color(47, 49);
export const bgBrightBlack: PlainStyleFn = /* @__PURE__ */ color(100, 49);
export const bgBrightRed: PlainStyleFn = /* @__PURE__ */ color(101, 49);
export const bgBrightGreen: PlainStyleFn = /* @__PURE__ */ color(102, 49);
export const bgBrightYellow: PlainStyleFn = /* @__PURE__ */ color(103, 49);
export const bgBrightBlue: PlainStyleFn = /* @__PURE__ */ color(104, 49);
export const bgBrightMagenta: PlainStyleFn = /* @__PURE__ */ color(105, 49);
export const bgBrightCyan: PlainStyleFn = /* @__PURE__ */ color(106, 49);
export const bgBrightWhite: PlainStyleFn = /* @__PURE__ */ color(107, 49);
export const bold: PlainStyleFn = /* @__PURE__ */ modifier(1, 22);
export const dim: PlainStyleFn = /* @__PURE__ */ modifier(2, 22);
export const italic: PlainStyleFn = /* @__PURE__ */ modifier(3, 23);
export const underline: PlainStyleFn = /* @__PURE__ */ modifier(4, 24);
export const inverse: PlainStyleFn = /* @__PURE__ */ modifier(7, 27);
export const hidden: PlainStyleFn = /* @__PURE__ */ modifier(8, 28);
export const strikethrough: PlainStyleFn = /* @__PURE__ */ modifier(9, 29);
