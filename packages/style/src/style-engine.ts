import type { Capabilities } from "./capability.ts";
import type { PlainStyleFn, StyleFn, StyleInput } from "./types.ts";

export interface AnsiPair {
	readonly open: string;
	readonly close: string;
}

export function applyStyle(text: string, { open, close }: AnsiPair): string {
	if (text === "") {
		return "";
	}
	// Reopen after a matching inner close. A callback keeps $ patterns in URLs literal.
	if (text.includes(close)) {
		text = text.replaceAll(close, () => close + open);
	}
	return open + text + close;
}

function isTemplateStringsArray(
	value: StyleInput | TemplateStringsArray,
): value is TemplateStringsArray {
	return Array.isArray(value) && "raw" in value && Array.isArray(value.raw);
}

/**
 * Resolve the text of a style function call: a direct `fn(text)` call passes
 * `text` through; a tagged template `` fn`a ${b}` `` joins its cooked strings
 * with each value coerced via `String(...)`.
 */
function callText(
	first: StyleInput | TemplateStringsArray,
	values: ReadonlyArray<unknown>,
): string {
	if (!isTemplateStringsArray(first)) {
		return String(first ?? "");
	}
	let text = "";
	for (let i = 0; i < first.length; i++) {
		text += first[i] ?? "";
		if (i < values.length) {
			text += String(values[i]);
		}
	}
	return text;
}

type Render = (text: string, fixed?: Capabilities) => string;

// A bundled theme may have a different copy of Style. Version the private rendering contract.
const renderKey: unique symbol = /* @__PURE__ */ Symbol.for("crustjs.style.v1");
type BindableStyle = StyleFn & { readonly [renderKey]?: Render };

export function styleFn(render: Render): PlainStyleFn {
	const style = (first: StyleInput | TemplateStringsArray, ...values: Array<unknown>) =>
		render(callText(first, values));
	return Object.defineProperty(style, renderKey, { value: render });
}

export function compose(styles: ReadonlyArray<BindableStyle>, fixed?: Capabilities): PlainStyleFn {
	const steps = styles.map((style) => style[renderKey] ?? ((text: string) => style(text)));
	return styleFn((text, settings = fixed) => {
		for (const render of steps) {
			text = render(text, settings);
		}
		return text;
	});
}
