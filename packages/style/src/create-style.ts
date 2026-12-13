import { resolveCapabilities } from "./capability.ts";
import { compose } from "./style-engine.ts";
import type { PlainStyleFn, StyleFn, StyleOptions } from "./types.ts";

/** Compose styles left to right: `pipe(bold, red)(text)` is `red(bold(text))`. */
export function pipe(...styles: Array<StyleFn>): PlainStyleFn {
	return compose(styles);
}

/** Bind built-in styles, including those inside pipes, to one output without writing to it. */
export function createStyle(options?: StyleOptions): typeof pipe {
	const fixed = resolveCapabilities(options);
	return (...styles) => compose(styles, fixed);
}
