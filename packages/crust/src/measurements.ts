import type { ArtifactKind } from "./artifact-kinds.ts";
import type { BuildRuntime, BunTarget, NodeTarget } from "./targets.ts";

export type RuntimeSource = "from package.json" | "inferred from @types/node" | "default";

/** CLI-only observations. Never retain the plan, command names, or compiler output. */
export interface BuildMeasurements {
	mode?: {
		runtime: BuildRuntime;
		artifact: ArtifactKind;
		source: RuntimeSource;
		targets: ReadonlyArray<BunTarget | NodeTarget> | undefined;
		entryCount: number;
		typecheck: boolean;
		validate: boolean;
		bytecode: boolean;
		aot: boolean;
		codeCache: boolean;
	};
	optimizedEntries?: number;
	cachedTargets?: number;
}
