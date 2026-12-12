import type { AnsiPair } from "./ansi-codes.ts";
import { resolveModifierCapability } from "./capability.ts";
import { applyStyle } from "./style-engine.ts";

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

/**
 * Create an OSC 8 hyperlink escape pair for `url`. Backs {@link link} and
 * the `link` method on style instances; also used to validate URLs when
 * hyperlink emission is disabled.
 *
 * @param url - Target URL. Must contain only printable ASCII characters
 *   and no spaces (per the OSC 8 spec). URL-encode characters outside
 *   that range before passing.
 * @param options - Optional {@link HyperlinkOptions} — currently just
 *   `id` for grouping multi-segment links.
 * @returns An {@link AnsiPair} whose `open` carries the URL and `close`
 *   terminates the hyperlink.
 * @throws {TypeError} If `url` contains spaces or non-printable ASCII,
 *   or if `options.id` contains `":"` / `";"` (reserved by OSC 8) or
 *   non-printable characters.
 *
 * @internal
 */
export function linkCode(url: string, options?: HyperlinkOptions): AnsiPair {
	assertMatches(url, "hyperlink URL", /^[\u0021-\u007e]*$/, " without spaces");
	const params = serializeParams(options);
	return {
		open: `${OSC}8;${params};${url}${ST}`,
		close: HYPERLINK_CLOSE,
	};
}

/**
 * Wrap `text` in OSC 8 hyperlink escape sequences.
 *
 * @param text - The visible label.
 * @param url - Target URL. Must contain only printable ASCII characters
 *   and no spaces (per the OSC 8 spec); URL-encode anything outside that
 *   range before passing.
 * @param options - Optional {@link HyperlinkOptions}.
 * @returns The styled string.
 * @throws {TypeError} If `url` contains spaces or non-printable ASCII,
 *   or if `options.id` contains `":"` / `";"` (reserved by OSC 8) or
 *   non-printable characters.
 *
 * @example
 * ```ts
 * import { link } from "@crustjs/style";
 *
 * console.log(link("docs", "https://crustjs.com"));
 * console.log(link("page 1", "https://example.com/p1", { id: "intro" }));
 * ```
 */
export function link(text: string, url: string, options?: HyperlinkOptions): string {
	return renderLink(text, url, options, resolveModifierCapability());
}

export function renderLink(
	text: string,
	url: string,
	options: HyperlinkOptions | undefined,
	enabled: boolean,
): string {
	// Validate URLs and IDs even when the output cannot display links.
	const pair = linkCode(url, options);
	return enabled ? applyStyle(text, pair) : text;
}
