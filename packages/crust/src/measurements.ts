import type { ArtifactKind } from "./artifact-kinds.ts";
import type { BuildRuntime, BunTarget, NodeTarget } from "./targets.ts";

export type RuntimeSource = "from package.json" | "inferred from @types/node" | "default";

type TimedPhase = "typecheck" | "validation" | "compile";

export const failureCategories = {
	command: "other",
	plan: "configuration",
	toolchain: "dependency",
	typecheck: "typescript",
	validation: "validation",
	compile: "compiler",
	stage: "distribution",
	combine: "distribution",
	publish: "distribution",
	registry: "registry",
} as const;

export type FailureStage = keyof typeof failureCategories;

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
	stage?: FailureStage | undefined;
	times?: Partial<Record<TimedPhase, number>>;
	outputBytes?: number;
	optimizedEntries?: number;
	cachedTargets?: number;
}

/** Keep a failed phase as the failure site. Sum entry times before rounding. */
export async function measurePhase<T>(
	stats: BuildMeasurements | undefined,
	phase: TimedPhase,
	work: () => Promise<T>,
): Promise<T> {
	if (!stats) {
		return work();
	}
	const started = performance.now();
	const previous = stats.stage;
	stats.stage = phase;
	try {
		const result = await work();
		stats.stage = previous;
		return result;
	} finally {
		const times = (stats.times ??= {});
		times[phase] = (times[phase] ?? 0) + (performance.now() - started);
	}
}
