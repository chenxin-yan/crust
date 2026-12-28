import { getTerminalSignal } from "@crustjs/utils/terminal";
import { telemetry } from "crustjs/extensions";
import type { TelemetryEvent, TelemetrySendContext } from "crustjs/extensions";

import type { ArtifactKind } from "./artifact-kinds.ts";
import { failureCategories } from "./measurements.ts";
import type { BuildMeasurements } from "./measurements.ts";
import type { BuildRuntime } from "./targets.ts";
import { postTelemetry, TELEMETRY_TIMEOUT_MS } from "./telemetry-request.ts";

interface Measurements extends BuildMeasurements {
	exception?: (
		signal: AbortSignal,
	) => Promise<{ code: string; type: string; line: number; column: number } | undefined>;
	dryRun?: boolean;
	publish?: { runtime: BuildRuntime; artifact: ArtifactKind };
}

// The action and the sender share the invocation signal, not the delivery deadline.
const observations = new WeakMap<AbortSignal, Measurements>();

export function measureCommand(signal: AbortSignal): Measurements {
	const measurements: Measurements = observations.get(signal) ?? {};
	observations.set(signal, measurements);
	return measurements;
}

function milliseconds(time?: number) {
	return time === undefined ? undefined : Math.round(time);
}

function coverage(count: number, total: number) {
	return count === 0 ? "none" : count === total ? "all" : "some";
}

function buildFields(measurements: Measurements, completed: boolean) {
	const { mode, cachedTargets, optimizedEntries = 0 } = measurements;
	if (!mode) {
		return undefined;
	}
	const runtimeSource = {
		"from package.json": "explicit",
		"inferred from @types/node": "inferred",
		default: "default",
	}[mode.source];
	const launcherCoverage = coverage(optimizedEntries, mode.entryCount);
	const packageBuild = mode.artifact === "package";
	return {
		runtime: mode.runtime,
		artifact: mode.artifact,
		runtime_source: runtimeSource,
		typecheck_duration_ms: milliseconds(measurements.times?.typecheck),
		validation_duration_ms: milliseconds(measurements.times?.validation),
		compile_duration_ms: milliseconds(measurements.times?.compile),
		output_size_bytes: completed ? measurements.outputBytes : undefined,
		targets: mode.targets,
		entry_count: mode.entryCount,
		typecheck: mode.typecheck,
		validate: mode.validate,
		bytecode: mode.bytecode,
		aot: mode.aot,
		// The codeCache option applies to packages, not Node executables.
		code_cache: packageBuild && mode.runtime === "node" ? mode.codeCache : undefined,
		bytecode_applied: completed && mode.bytecode && packageBuild ? launcherCoverage : undefined,
		code_cache_applied:
			completed && mode.runtime === "node" && (!packageBuild || mode.codeCache)
				? mode.targets
					? coverage(cachedTargets ?? 0, mode.targets.length)
					: launcherCoverage
				: undefined,
	};
}

function hostFields() {
	const { platform, arch, versions } = process;
	const runtime = versions.bun === undefined ? "node" : "bun";
	const version = versions.bun ?? versions.node;
	return {
		os: platform === "darwin" || platform === "linux" || platform === "win32" ? platform : "other",
		arch: ["arm64", "x64", "arm", "ia32", "riscv64"].includes(arch) ? arch : "other",
		host_runtime: runtime,
		host_runtime_version: /^\d{1,4}\.\d{1,4}\.\d{1,4}(?=$|[-+])/.exec(version)?.[0],
	};
}

export function usageTelemetry(version: string) {
	return telemetry({
		env: "CRUST_TELEMETRY",
		enabled: "opt-out",
		timeoutMs: TELEMETRY_TIMEOUT_MS,
		send: (event, ctx) => sendUsage(event, version, ctx),
	});
}

// Keep the marker separate from the user's preference. Losing state must
// repeat the disclosure, never turn a saved opt-out back on.
async function sawNotice({ stderr, signal }: TelemetrySendContext) {
	const { createStore, stateDir } = await import("@crustjs/store");
	const notice = createStore({
		dirPath: stateDir("crust"),
		// Use a new marker when the fields change, without invalidating older CLIs' notices.
		name: "telemetry-notice-v5",
		access: "private",
		fields: { shown: { type: "boolean", required: true } },
	});
	const saved = await notice.safeRead();
	signal.throwIfAborted();
	if (saved.status === "valid" && saved.config.shown) {
		return true;
	}
	stderr(
		"Crust will collect anonymous usage data on future interactive runs.\n\n" +
			"Opt out: npx crust telemetry disable or set CRUST_TELEMETRY=0\n" +
			"Learn more: https://crustjs.com/docs/telemetry",
	);
	await notice.write({ shown: true });
	return false;
}

// The telemetry extension checks the preference before calling this sender
// and isolates errors from both local state and the network.
async function sendUsage(event: TelemetryEvent, version: string, ctx: TelemetrySendContext) {
	const [, command] = event.command;
	if (
		event.ci ||
		event.outcome === "handled" ||
		(command !== "build" && command !== "combine" && command !== "publish") ||
		!ctx.interactive
	) {
		return;
	}
	// ctx.signal controls delivery, not cancellation of the command.
	const invocation = getTerminalSignal();
	const measurements = invocation ? observations.get(invocation) : undefined;
	const outcome = invocation?.aborted ? "cancelled" : event.outcome;
	const stage = outcome === "failed" ? (measurements?.stage ?? "command") : undefined;
	const preview = process.env.CRUST_TELEMETRY_DEBUG === "1";
	if (!preview && !(await sawNotice(ctx))) {
		return;
	}
	const exception = stage
		? await measurements?.exception?.(ctx.signal).catch(() => undefined)
		: undefined;
	ctx.signal.throwIfAborted();
	const body = JSON.stringify({
		exception,
		event: "command_finished",
		command,
		version,
		outcome,
		duration_ms: event.durationMs,
		failure_stage: stage,
		failure_category: stage && failureCategories[stage],
		...hostFields(),
		...(command === "build" && measurements
			? buildFields(measurements, outcome === "completed")
			: undefined),
		dry_run: measurements?.dryRun,
		...(measurements?.publish && {
			runtime: measurements.publish.runtime,
			artifact: measurements.publish.artifact,
		}),
	});
	if (preview) {
		ctx.stderr(body);
		return;
	}
	await postTelemetry("https://crustjs.com/api/telemetry", body, ctx.signal);
}
