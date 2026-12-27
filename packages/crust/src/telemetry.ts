import { isTerminal } from "@crustjs/utils/terminal";
import { telemetry } from "crustjs/extensions";
import type { TelemetryEvent } from "crustjs/extensions";

export function usageTelemetry(version: string) {
	return telemetry({
		env: "CRUST_TELEMETRY",
		enabled: "opt-out",
		send: (event, { signal }) => sendUsage(event, version, signal),
	});
}

// Keep the marker separate from the user's preference. Losing state must
// repeat the disclosure, never turn a saved opt-out back on.
async function sawNotice() {
	const { createStore, stateDir } = await import("@crustjs/store");
	const notice = createStore({
		dirPath: stateDir("crust"),
		name: "telemetry-notice",
		access: "private",
		fields: { shown: { type: "boolean", required: true } },
	});
	const saved = await notice.safeRead();
	if (saved.status === "valid" && saved.config.shown) {
		return true;
	}
	process.stderr.write(
		"Crust will report command name, CLI version, outcome and duration range on future interactive runs.\n" +
			"Disable with `crust telemetry disable` (prefix with npx for local installs) or CRUST_TELEMETRY=0. Details: https://crustjs.com/docs/telemetry\n",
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
async function sendUsage(event: TelemetryEvent, version: string, signal: AbortSignal) {
	const [, command] = event.command;
	if (
		event.ci ||
		event.outcome === "handled" ||
		(command !== "build" && command !== "combine" && command !== "publish") ||
		!isTerminal(0) ||
		!isTerminal(1) ||
		!isTerminal(2) ||
		process.argv.some((arg) => arg === "--json" || arg.startsWith("--json="))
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
		process.stderr.write(body + "\n");
		return;
	}
	if (!(await sawNotice())) {
		return;
	}
	await fetch("https://crustjs.com/api/telemetry", {
		method: "POST",
		headers: { "content-type": "application/json" },
		redirect: "error",
		body,
		signal: AbortSignal.any([signal, AbortSignal.timeout(250)]),
	});
}
