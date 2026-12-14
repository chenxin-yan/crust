import { resolveModifierCapability } from "./capability.ts";
import { applyStyle, styleFn } from "./style-engine.ts";
import type { PlainStyleFn } from "./types.ts";

const OSC = "\u001b]";
const ST = "\u001b\\";
// A literal, not built from `OSC` and `ST`, so a bundle without `link` leaves it out.
const HYPERLINK_CLOSE = "\u001b]8;;\u001b\\";
export interface HyperlinkOptions {
	/**
	 * Optional OSC 8 hyperlink id used by some terminals to keep visually
	 * separated segments grouped as a single hovered link.
	 */
	readonly id?: string | undefined;
}

function assertMatches(value: string, label: string, pattern: RegExp, suffix = ""): void {
	if (!pattern.test(value)) {
		throw new TypeError(
			`Invalid ${label}: ${JSON.stringify(value)} must contain only printable ASCII characters${suffix}.`,
		);
	}
}

function serializeParams(options?: HyperlinkOptions): string {
	const id = options?.id;
	if (id === undefined || id === "") {
		return "";
	}

	assertMatches(id, "hyperlink id", /^[\u0020-\u007e]*$/);
	if (id.includes(":") || id.includes(";")) {
		throw new TypeError('Invalid hyperlink id: ":" and ";" are reserved by the OSC 8 format.');
	}

	return `id=${id}`;
}

/** Create an OSC 8 link style. Validate the URL and id even if emission is disabled. */
export function link(url: string, options?: HyperlinkOptions): PlainStyleFn {
	assertMatches(url, "hyperlink URL", /^[\u0021-\u007e]*$/, " without spaces");
	const params = serializeParams(options);
	const pair = {
		open: `${OSC}8;${params};${url}${ST}`,
		close: HYPERLINK_CLOSE,
	};
	return styleFn((text, fixed) =>
		(fixed?.modifiers ?? resolveModifierCapability()) ? applyStyle(text, pair) : text,
	);
}
