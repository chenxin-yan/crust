import { telemetry } from "crustjs/extensions";
import type { TelemetryEvent, TelemetrySendContext } from "crustjs/extensions";

import { postTelemetry, TELEMETRY_TIMEOUT_MS } from "./telemetry-request.ts";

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
		name: "telemetry-notice",
		access: "private",
		fields: { shown: { type: "boolean", required: true } },
	});
	const saved = await notice.safeRead();
	signal.throwIfAborted();
	if (saved.status === "valid" && saved.config.shown) {
		return true;
	}
	stderr(
		"Crust will report command name, CLI version, outcome and duration range on future interactive runs.\n" +
			"Disable with `crust telemetry disable` (prefix with npx for local installs) or CRUST_TELEMETRY=0. Details: https://crustjs.com/docs/telemetry",
	);
	await notice.write({ shown: true });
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
	const body = JSON.stringify({
		event: "command_finished",
		command,
		version,
		outcome: event.outcome,
		duration: durationBucket(event.durationMs),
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
