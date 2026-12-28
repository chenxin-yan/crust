import { getTerminalSignal } from "@crustjs/utils/terminal";
import { telemetry } from "crustjs/extensions";
import type { TelemetryEvent, TelemetrySendContext } from "crustjs/extensions";

import type { ArtifactKind } from "./artifact-kinds.ts";
import type { BuildRuntime } from "./targets.ts";
import { postTelemetry, TELEMETRY_TIMEOUT_MS } from "./telemetry-request.ts";

// The action and the sender share the invocation signal. Never retain the
// plan itself: it also contains paths, project metadata and build constants.
const builds = new WeakMap<AbortSignal, { runtime: BuildRuntime; artifact: ArtifactKind }>();

export function recordBuildMode(
	signal: AbortSignal,
	runtime: BuildRuntime,
	artifact: ArtifactKind,
) {
	builds.set(signal, { runtime, artifact });
}

export function usageTelemetry(version: string) {
	return telemetry({
		env: "CRUST_TELEMETRY",
		enabled: "opt-out",
		timeoutMs: TELEMETRY_TIMEOUT_MS,
		send: (event, ctx) => sendUsage(event, version, ctx),
	});
}

// Bump when the fields we report change. The original marker had only "shown".
const NOTICE_REVISION = 2;

// Keep the marker separate from the user's preference. Losing state must
// repeat the disclosure, never turn a saved opt-out back on.
async function sawNotice({ stderr, signal }: TelemetrySendContext) {
	const { createStore, stateDir } = await import("@crustjs/store");
	const notice = createStore({
		dirPath: stateDir("crust"),
		name: "telemetry-notice",
		access: "private",
		fields: { revision: { type: "number", required: true } },
	});
	const saved = await notice.safeRead();
	signal.throwIfAborted();
	if (saved.status === "valid" && saved.config.revision === NOTICE_REVISION) {
		return true;
	}
	stderr(
		"Crust will collect anonymous usage data on future interactive runs.\n\n" +
			"Opt out: crust telemetry disable or set CRUST_TELEMETRY=0\n" +
			"Learn more: https://crustjs.com/docs/telemetry",
	);
	await notice.write({ revision: NOTICE_REVISION });
	return false;
}

function durationBucket(ms: number) {
	if (ms < 1000) {
		return "<1s";
	}
	if (ms < 5000) {
		return "1-5s";
	}
	return ms < 30_000 ? "5-30s" : "30s+";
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
	const mode = command === "build" && invocation ? builds.get(invocation) : undefined;
	const os = process.platform;
	const body = JSON.stringify({
		event: "command_finished",
		command,
		version,
		outcome: invocation?.aborted ? "cancelled" : event.outcome,
		duration: durationBucket(event.durationMs),
		os: os === "darwin" || os === "linux" || os === "win32" ? os : "other",
		runtime: mode?.runtime,
		artifact: mode?.artifact,
	});
	if (process.env.CRUST_TELEMETRY_DEBUG === "1") {
		ctx.stderr(body);
		return;
	}
	if (!(await sawNotice(ctx))) {
		return;
	}
	await postTelemetry("https://crustjs.com/api/telemetry", body, ctx.signal);
}
