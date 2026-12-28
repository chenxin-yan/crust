import { readFile } from "node:fs/promises";

import { planBuild, runBuild } from "./build.ts";
import { combine } from "./combine.ts";
import { runDistributeBuild } from "./distribute.ts";
import { firstFrame, containsFrame } from "./owned-frame.ts";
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

export async function cliException(error: Error, signal: AbortSignal) {
	const frame = firstFrame(error);
	if (!frame || frame.file !== import.meta.url) {
		return undefined;
	}
	// Never open a path from the stack.
	const source = await readFile(new URL(import.meta.url), { encoding: "utf8", signal });
	signal.throwIfAborted();
	for (const [code, fn] of Object.entries(sites)) {
		if (containsFrame(source, fn, frame)) {
			return { code, type: frame.type, line: frame.line, column: frame.column };
		}
	}
	return undefined;
}
