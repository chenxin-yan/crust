import { readFileSync } from "node:fs";

import { planBuild, runBuild } from "./build.ts";
import { combine } from "./combine.ts";
import { runDistributeBuild } from "./distribute.ts";
import { publishStagedPackages } from "./publish.ts";

// Only these first-party functions in the installed, single-file CLI can
// establish ownership. A frame anywhere else in the bundle is ambiguous.
const sites = {
	plan_build: planBuild,
	build: runBuild,
	distribute: runDistributeBuild,
	combine,
	publish: publishStagedPackages,
} as const;

export function cliException(error: Error) {
	const type =
		Object.getPrototypeOf(error) === TypeError.prototype
			? "TypeError"
			: Object.getPrototypeOf(error) === ReferenceError.prototype
				? "ReferenceError"
				: Object.getPrototypeOf(error) === RangeError.prototype
					? "RangeError"
					: undefined;
	if (!type || "code" in error || "cause" in error || error.name !== type) {
		return undefined;
	}
	const stack = error.stack;
	const header = `${type}: ${error.message}\n`;
	if (!stack?.startsWith(header)) {
		return undefined;
	}
	const frame = stack.slice(header.length).split("\n", 1)[0];
	if (!frame) {
		return undefined;
	}
	const location = /:(\d+):(\d+)\)?$/.exec(frame);
	if (!location || !frame.slice(0, location.index).endsWith(`(${import.meta.url}`)) {
		return undefined;
	}
	// Minified bundles also contain dependencies. Check the actual text span
	// of the function object, not its name, the package path or a caller frame.
	// Never open a path from the stack.
	const source = readFileSync(new URL(import.meta.url), "utf8");
	const line = Number(location[1]);
	const column = Number(location[2]);
	const lines = source.split("\n");
	const text = lines[line - 1];
	if (!text || column < 1 || column > text.length) {
		return undefined;
	}
	const offset = lines.slice(0, line - 1).reduce((n, s) => n + s.length + 1, 0) + column - 1;
	for (const [code, fn] of Object.entries(sites)) {
		const body = Function.prototype.toString.call(fn);
		const start = source.indexOf(body);
		if (
			start >= 0 &&
			start <= offset &&
			offset < start + body.length &&
			source.lastIndexOf(body) === start
		) {
			return { code, type, line, column };
		}
	}
	return undefined;
}
