// Bundled into both official tools. Neither generated apps nor the framework
// import this policy or send anything to Crust.
import type { TelemetrySendContext } from "crustjs/extensions";

import { postTelemetry, TELEMETRY_TIMEOUT_MS } from "./telemetry-request.ts";

export const usageOptions = {
	env: "CRUST_TELEMETRY",
	enabled: "opt-out",
	timeoutMs: TELEMETRY_TIMEOUT_MS,
} as const;

const endpoint = "https://crustjs.com/api/telemetry";
const disclosure =
	"Crust collects anonymous usage data to improve the CLI.\n\n" +
	"Opt out: npx @crustjs/cli telemetry disable or set CRUST_TELEMETRY=0\n" +
	"Learn more: https://crustjs.com/docs/modules/crust#telemetry";

async function disclose({ stderr, signal }: TelemetrySendContext) {
	const { createStore, stateDir } = await import("@crustjs/store");
	const notice = createStore({
		dirPath: stateDir("crust"),
		name: "telemetry-notice-v6",
		access: "private",
		fields: { shown: { type: "boolean", required: true } },
	});
	const saved = await notice.safeRead();
	signal.throwIfAborted();
	if (saved.status !== "valid" || !saved.config.shown) {
		stderr(disclosure);
		return notice;
	}
	return undefined;
}

// Claim before delivery: prefer a missed count to retries or an installation ID.
// The initial read keeps ordinary runs lock-free. Recheck under the store lock
// so concurrent crust invocations cannot both claim the same month.
export async function claimMonth(month: string, preview: boolean, signal: AbortSignal) {
	const { createStore, stateDir, strictLock } = await import("@crustjs/store");
	const activity = createStore({
		dirPath: stateDir("crust"),
		// Older create-crust releases can still claim the shared telemetry-activity marker.
		name: "telemetry-cli-activity",
		access: "private",
		lock: strictLock({ timeoutMs: TELEMETRY_TIMEOUT_MS }),
		fields: { lastReportedMonth: { type: "string", default: "" } },
	});
	if ((await activity.read()).lastReportedMonth >= month) {
		return false;
	}
	if (preview) {
		return true;
	}
	let claimed = false;
	await activity.update(
		(current) => {
			signal.throwIfAborted();
			if (current.lastReportedMonth >= month) {
				return current;
			}
			claimed = true;
			return { lastReportedMonth: month };
		},
		{ signal },
	);
	return claimed;
}

export async function reportUsage(
	body: { event: "command_finished" | "project_created"; version: string; ci: boolean },
	ctx: TelemetrySendContext,
) {
	const { ci } = body;
	const preview = process.env.CRUST_TELEMETRY_DEBUG === "1";
	const notice = ctx.interactive && !ci && !preview ? await disclose(ctx) : undefined;
	const deliver = async (event: object) => {
		ctx.signal.throwIfAborted();
		const json = JSON.stringify(event);
		if (preview) {
			ctx.stderr(json);
		} else {
			await postTelemetry(endpoint, json, ctx.signal);
		}
	};
	const activity = async () => {
		if (ci || body.event !== "command_finished") {
			return;
		}
		if (await claimMonth(new Date().toISOString().slice(0, 7), preview, ctx.signal)) {
			await deliver({ event: "monthly_active_installation", version: body.version });
		}
	};
	// A failed notice write should repeat the disclosure, not block delivery.
	await Promise.allSettled([deliver(body), activity(), notice?.write({ shown: true })]);
}
