/**
 * Compile-only check of the public library surface. The body mirrors the
 * "Programmatic builds" example in apps/docs/content/docs/guide/build-and-distribution.mdx,
 * which imports from "@crustjs/crust"; keep the two in sync.
 */
import type { BuildArtifact, BuildOptions, BuildReport, BuildResult } from "./index.ts";
import { build } from "./index.ts";

async function _release(): Promise<void> {
	const result = await build({
		cwd: process.cwd(), // default; package.json bin and crust are read from here
		artifact: "binary", // overrides crust.artifact; "package" stages a runtime package instead
		targets: ["bun-linux-x64", "bun-darwin-arm64"], // overrides crust.targets; omit for config, then this machine's target
		envFiles: [".env.production"],
		// oxlint-disable-next-line eslint/no-console -- the docs example prints, and this file is compiled, never run
		onLog: (line) => console.log(line), // silent without it
	});

	// oxlint-disable-next-line eslint/no-console -- the docs example prints, and this file is compiled, never run
	console.log(result.stageDir); // <cwd>/.crust
	for (const artifact of result.artifacts) {
		if (artifact.kind === "executable") {
			// oxlint-disable-next-line eslint/no-console -- the docs example prints, and this file is compiled, never run
			console.log(`${artifact.command} for ${artifact.target}: ${artifact.path}`);
		}
	}
	for (const [command, report] of Object.entries(result.reports ?? {})) {
		// oxlint-disable-next-line eslint/no-console -- the docs example prints, and this file is compiled, never run
		console.log(
			command,
			report.extensions.map((extension) => extension.id),
		);
	}
}

// Every option is optional in the type (crust.artifact may supply the artifact); the callback may take the stream too.
const options: BuildOptions = {};
const _runtimePackage: BuildOptions = { artifact: "package" };
// Known targets are completion hints; computed strings stay accepted and are checked at build time.
declare const computedTargets: Array<string>;
const _dynamicTargets: BuildOptions = { targets: computedTargets };
// Constants are JSON scalars, used as that literal.
const _constants: BuildOptions = {
	define: { "process.env.APP_RELEASE": "1.2.3", __DEV__: false, retries: 3, proxy: null },
};
const _withStream: BuildOptions = {
	onLog: (_line, stream) => stream satisfies "stdout" | "stderr",
};
const _artifact: BuildArtifact = {
	kind: "launcher",
	path: "/x/.crust/root/bin/x.js",
	command: "x",
};
const result: Promise<BuildResult> = build(options);
declare const report: BuildReport;
report.extensions[0]?.files satisfies ReadonlyArray<string> | undefined;

// @ts-expect-error unknown option
void build({ target: ["bun-linux-x64"] });
// @ts-expect-error artifact is "package" or "binary"
void build({ artifact: "standalone" });
// @ts-expect-error a constant is a scalar, not a list
void build({ define: { regions: ["eu"] } });
// @ts-expect-error an executable always names its target
const _executable: BuildArtifact = { kind: "executable", path: "", command: "x" };

void result;
