import { telemetry } from "../../src/extensions/index.ts";
import type { TelemetrySendContext } from "../../src/extensions/index.ts";
import { run as runApp, defineCommand } from "../../src/index.ts";
import type { AnyCommandDefinition, Extension, NoKeys } from "../../src/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _telemetryOptions() {
	defineCommand("app").extend(telemetry({ env: "APP_TELEMETRY", enabled: "opt-in", send }));
	defineCommand("app").extend(
		telemetry({
			env: "APP_TELEMETRY",
			enabled: "opt-out",
			timeoutMs: 250,
			send: async (event, ctx) => {
				const _context: TelemetrySendContext = ctx;
				const _aborted: boolean = ctx.signal.aborted;
				const _decision: "env" | "saved" | "default" = ctx.decidedBy;
				const _interactive: boolean = ctx.interactive;
				ctx.stderr("Preview");
				type _EventFields = Expect<
					Equal<keyof typeof event, "command" | "ci" | "outcome" | "durationMs">
				>;
				const _command: ReadonlyArray<string> = event.command;
				const _outcome: "completed" | "failed" | "handled" = event.outcome;
				const _numbers: number = event.durationMs;
				const _ci: boolean = event.ci;
			},
		}),
	);
	// @ts-expect-error The app chooses opt-in or opt-out; there is no default.
	telemetry({ env: "APP_TELEMETRY", send });
	// @ts-expect-error The app must name its telemetry environment variable.
	telemetry({ enabled: "opt-out", send });
	// @ts-expect-error Only "opt-in" and "opt-out".
	telemetry({ env: "APP_TELEMETRY", enabled: true, send });
	// @ts-expect-error The app supplies send; Crust has no network code.
	telemetry({ env: "APP_TELEMETRY", enabled: "opt-in" });
	// @ts-expect-error Options are required.
	telemetry();
}

function host() {
	const deploy = defineCommand("deploy")
		.flags({ force: { type: "boolean" } })
		.action(() => {});
	return defineCommand("acme").add(deploy);
}
const send = async () => {};

// The default `telemetry` command keeps the host's command tree closed and returns the state.
async function _telemetryDefaultCommand() {
	const app = host().extend(telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send }));
	void runApp(app, ["deploy"], { flags: { force: true } });
	const outcome = await runApp(app, ["telemetry"]);
	if (outcome.status === "completed") {
		const _sending: boolean = outcome.result.sending;
		const _decidedBy: "do-not-track" | "env" | "saved" | "default" = outcome.result.decidedBy;
		const _saved: "on" | "off" | "unreadable" | undefined = outcome.result.saved;
		const _fallback: "on" | "off" = outcome.result.default;
	}
	for (const run of [
		await runApp(app, ["telemetry", "status"]),
		await runApp(app, ["telemetry", "enable"]),
		await runApp(app, ["telemetry", "disable"]),
	]) {
		if (run.status === "completed") {
			const _resultSending: boolean = run.result.sending;
		}
	}
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void runApp(app, ["telemetry", "reset"]);
	// @ts-expect-error -- unknown flags on host commands stay rejected
	void runApp(app, ["deploy"], { flags: { forse: true } });
	void runApp(
		host().extend(
			telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send, commandName: undefined }),
		),
		["telemetry"],
	);
}

async function _companion() {
	const app = host().extend(
		telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", managedBy: "suite", send }),
	);
	await runApp(app, ["deploy"]);
	// @ts-expect-error The companion doesn't add a preference command.
	await runApp(app, ["telemetry"]);
	// @ts-expect-error Either install a command or use a companion's preference.
	telemetry({
		env: "ACME_TELEMETRY",
		enabled: "opt-out",
		managedBy: "suite",
		commandName: "privacy",
		send,
	});
}

// A literal `commandName` renames it without opening the tree.
function _telemetryLiteralCommand() {
	const app = host().extend(
		telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send, commandName: "analytics" }),
	);
	void runApp(app, ["analytics", "disable"]);
	// @ts-expect-error -- the default name is gone once renamed
	void runApp(app, ["telemetry"]);
	// @ts-expect-error -- unknown command paths stay rejected after extend()
	void runApp(app, ["deplyo"]);
}

// A name only known at runtime cannot be keyed statically, so the tree stays open.
function _telemetryDynamicCommand(commandName: string, options: { commandName?: "analytics" }) {
	const dynamic = telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send, commandName });
	const app = host().extend(dynamic);
	void runApp(app, [commandName]);
	void runApp(app, ["deploy"], { flags: { force: true } });
	// Its command list is Extension's open default, `ReadonlyArray<AnyCommandDefinition>`:
	// erased definitions with a `string` name and no `.as()`.
	type _DynamicCommands = Expect<
		Equal<
			typeof dynamic,
			Extension<
				NoKeys,
				[],
				NoKeys,
				ReadonlyArray<AnyCommandDefinition>,
				never,
				NoKeys,
				NoKeys,
				"crust:telemetry",
				"root"
			>
		>
	>;
	// An optional literal may be absent at runtime, so the tree stays open too.
	void runApp(
		host().extend(telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send, ...options })),
		["anything"],
	);
	telemetry({
		env: "ACME_TELEMETRY",
		enabled: "opt-out",
		send,
		// @ts-expect-error -- the command is a name, not a path
		commandName: ["admin", "telemetry"],
	});
}
