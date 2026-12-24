import { bg, bold, createStyle, fg, link, pipe, red } from "../src/index.ts";
import type { StyleFn } from "../src/index.ts";

function _styleFunctions(count: number) {
	const paint = createStyle({ output: process.stderr });
	const _template: string = red`Count: ${count}`;
	const _nullish: string = bold(undefined);
	const _theme: Record<string, StyleFn> = {
		label: bold,
		error: paint(bold, red),
		badge: pipe((text) => text.trim(), fg("red"), bg([1, 2, 3])),
		docs: link("https://crustjs.com"),
	};
	// @ts-expect-error A composer is not an instance with methods.
	paint.red("text");
	// @ts-expect-error Styles do not chain.
	bold.red("text");
	// @ts-expect-error Compositions expose no raw ANSI pair.
	const _open = pipe(red, bold).open;
	// @ts-expect-error Dynamic colors are style factories, not chain roots.
	fg("red").bold("text");
	// @ts-expect-error Pass the color first, then call the style.
	fg("text", "red");
	// @ts-expect-error Pass the color first, then call the style.
	bg("text", "red");
	// @ts-expect-error Pass the URL first, then call the style.
	link("text", "https://crustjs.com");
}
