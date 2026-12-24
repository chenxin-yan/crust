import type { BuildArtifact, BuildOptions, BuildReport, BuildResult } from "../src/index.ts";
import { build } from "../src/index.ts";

async function _release(): Promise<void> {
	const result = await build({
		cwd: process.cwd(),
		artifact: "binary",
		targets: ["bun-linux-x64", "bun-darwin-arm64"],
		envFiles: [".env.production"],
		onLog: (line) => line satisfies string,
	});

	result.stageDir satisfies string;
	for (const artifact of result.artifacts) {
		if (artifact.kind === "executable") {
			artifact.command satisfies string;
			artifact.target satisfies string;
			artifact.path satisfies string;
		}
	}
	for (const report of Object.values(result.reports ?? {})) {
		report.extensions.map((extension) => extension.id) satisfies Array<string>;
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
const _result: Promise<BuildResult> = build(options);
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
