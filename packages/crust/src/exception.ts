import { readFile } from "node:fs/promises";

import {
	planBuild,
	planRelease,
	readCrustConfig,
	resolveBinEntries,
	runBuild,
	withStage,
} from "./build.ts";
import { execBuild, execScriptBuild } from "./bundle.ts";
import { combine } from "./combine.ts";
import { resolveBinaryCompiler, resolveBunBuildRunner } from "./compilers.ts";
import { runDistributeBuild } from "./distribute.ts";
import { resolveNodeBinaryCompiler } from "./node-exe.ts";
import { firstFrame, owningSite } from "./owned-frame.ts";
import {
	assertStageMatchesProject,
	publishStagedPackages,
	readPublishManifest,
	validatePublishManifest,
} from "./publish.ts";
import { buildEntrypoint } from "./snapshot.ts";

// Only named first-party declarations in the installed, single-file CLI can
// establish ownership. A frame anywhere else in the bundle is ambiguous.
const sites = {
	plan_build: planBuild,
	build: runBuild,
	distribute: runDistributeBuild,
	combine,
	publish: publishStagedPackages,
	config: readCrustConfig,
	plan_release: planRelease,
	entries: resolveBinEntries,
	stage: withStage,
	bun_runner: resolveBunBuildRunner,
	bun_compiler: resolveBinaryCompiler,
	node_compiler: resolveNodeBinaryCompiler,
	snapshot: buildEntrypoint,
	binary: execBuild,
	bundle: execScriptBuild,
	manifest: readPublishManifest,
	validate_manifest: validatePublishManifest,
	publish_project: assertStageMatchesProject,
} as const;

export async function cliException(error: Error, signal: AbortSignal) {
	const frame = firstFrame(error);
	if (!frame || (frame.file !== import.meta.url && frame.file !== import.meta.filename)) {
		return undefined;
	}
	// Never open a path from the stack.
	const source = await readFile(new URL(import.meta.url), { encoding: "utf8", signal });
	signal.throwIfAborted();
	const code = owningSite(source, sites, frame);
	if (code) {
		return { code, type: frame.type, line: frame.line, column: frame.column };
	}
	return undefined;
}
