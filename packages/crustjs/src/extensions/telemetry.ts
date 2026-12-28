import type { StandardJSONSchema } from "@crustjs/utils/schema";
import { getTerminalIO, isCI } from "@crustjs/utils/terminal";

import { defineExtension } from "../api/extension.ts";
import type {
	NamedRootExtension,
	ExtensionContext,
	ExtensionFactory,
	InvocationOutcome,
} from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type {
	AnyCommandDefinition,
	CommandDefinition,
	CrustCommandContext,
} from "../command/crust.ts";
import type { CommandShape } from "../command/typed-run.ts";
import { declareResult } from "../parsing/schema.ts";
import type { NoKeys, OutputStream } from "../types.ts";

const TELEMETRY = "crust:telemetry";

/** One usage event. It never carries argument or flag values. */
export interface TelemetryEvent {
	/** Canonical names from the application root through the command that ran, e.g. `["acme", "deploy"]`. */
	readonly command: ReadonlyArray<string>;
	/** The invocation's outcome as this Extension's `postRun` saw it. */
	readonly outcome: InvocationOutcome["status"];
	/** Whole milliseconds from this Extension's `setup` to its `postRun`; `0` when its `setup` never ran. */
	readonly durationMs: number;
	/** Whether `CI` is set to something other than empty, `0`, or `false`. */
	readonly ci: boolean;
}

/** Delivery controls for this invocation. Not part of the usage event. */
export interface TelemetrySendContext {
	/** Aborted with a `TimeoutError` at the delivery deadline, independent of command cancellation. */
	readonly signal: AbortSignal;
	/** All three invocation streams are terminals and the renderer permits interaction. Independent of `event.ci`. */
	readonly interactive: boolean;
	/** The invocation's standard error stream, for notices or local previews. */
	readonly stderr: OutputStream;
	/** Which setting permitted delivery: the app's variable, the saved choice or the opt-out default. */
	readonly decidedBy: "env" | "saved" | "default";
}

interface DeliveryOptions {
	/**
	 * Environment variable through which the user turns telemetry on or off for the runs where it
	 * is set, such as `"ACME_TELEMETRY"`: `0` or `false` (any letter case) turns it off, any other
	 * non-empty value on, over the saved setting. `DO_NOT_TRACK` set to anything but empty or `0`
	 * turns it off over both.
	 */
	env: string;
	/**
	 * What applies when neither variable nor a saved setting decides: `"opt-in"` sends nothing,
	 * `"opt-out"` sends.
	 */
	enabled: "opt-in" | "opt-out";
	/**
	 * Milliseconds to wait for `send` before aborting its signal and continuing.
	 * @default 1000
	 */
	timeoutMs?: number | undefined;
	/** Delivers or filters one event. Honor the signal to release pending work. Failures are ignored. */
	send: (event: TelemetryEvent, ctx: TelemetrySendContext) => Promise<void>;
}

export type TelemetryOptions = DeliveryOptions &
	(
		| {
				/**
				 * Name of the preference command. A literal keeps the host's command tree type-checked.
				 * @default "telemetry"
				 */
				commandName?: string | undefined;
				managedBy?: never;
		  }
		| {
				/** Read the preference saved by this other root command instead of installing a local management command. */
				managedBy: string;
				commandName?: never;
		  }
	);

/** What the `telemetry` command prints under `--json` and returns as its result. */
export interface TelemetryStatus {
	/** Whether the settings allow Crust to call `send`, before application filtering. */
	readonly sending: boolean;
	/** The first setting that decides: `DO_NOT_TRACK`, the app's variable, the saved choice, or `enabled`. */
	readonly decidedBy: "do-not-track" | TelemetrySendContext["decidedBy"];
	/** The saved choice; `"unreadable"` when the file cannot be read, absent when nothing is saved. */
	readonly saved?: SavedSetting;
	/** `"on"` under `"opt-out"`, `"off"` under `"opt-in"`. */
	readonly default: "on" | "off";
}

export type SavedSetting = "on" | "off" | "unreadable";

const STATUS_JSON_SCHEMA = {
	type: "object",
	properties: {
		sending: { type: "boolean", description: "Whether the settings allow telemetry" },
		decidedBy: {
			type: "string",
			enum: ["do-not-track", "env", "saved", "default"],
			description: "The first setting that decides",
		},
		saved: {
			type: "string",
			enum: ["on", "off", "unreadable"],
			description: "The saved choice; absent when nothing is saved",
		},
		default: {
			type: "string",
			enum: ["on", "off"],
			description: "What applies when nothing else decides",
		},
	},
	required: ["sending", "decidedBy", "default"],
	additionalProperties: false,
};

// A declaration, not a validator: TypeScript checks that the actions below return a status.
const statusSchema: StandardJSONSchema<TelemetryStatus> =
	/* @__PURE__ */ declareResult(STATUS_JSON_SCHEMA);

const DEFAULT_TELEMETRY_COMMAND = "telemetry";

type TelemetrySubcommandShape = CommandShape<[], NoKeys, NoKeys, TelemetryStatus, NoKeys>;

/** The contributed command, spelled out because the exported factory needs a declared type. */
type TelemetryCommandDefinition<Command extends string = typeof DEFAULT_TELEMETRY_COMMAND> =
	CommandDefinition<
		Command,
		readonly [],
		CommandShape<
			[],
			NoKeys,
			{
				status: TelemetrySubcommandShape;
				enable: TelemetrySubcommandShape;
				disable: TelemetrySubcommandShape;
			},
			TelemetryStatus,
			NoKeys
		>
	>;

// A non-literal name cannot be keyed statically, so it keeps the open command namespace.
type TelemetryCommands<Command extends string> = string extends Command
	? ReadonlyArray<AnyCommandDefinition>
	: readonly [TelemetryCommandDefinition<Command>];

/**
 * {@link telemetry}'s signature: a `commandName` that is always present flows into the host's
 * command tree, an absent one is `telemetry`, and a possibly absent one stays open.
 */
interface TelemetryExtension {
	(
		options: TelemetryOptions & { managedBy: string },
	): NamedRootExtension<typeof TELEMETRY, readonly []>;
	<const Command extends string>(
		options: TelemetryOptions & { commandName: Command },
	): NamedRootExtension<typeof TELEMETRY, TelemetryCommands<Command>>;
	(
		options: TelemetryOptions & { commandName?: undefined; managedBy?: never },
	): NamedRootExtension<typeof TELEMETRY, readonly [TelemetryCommandDefinition]>;
	// Omitted `Commands` is the open command namespace.
	(options: TelemetryOptions): NamedRootExtension<typeof TELEMETRY>;
	readonly id: typeof TELEMETRY;
}

const DEFAULT_TIMEOUT_MS = 1000;

/** Per invocation: `performance.now()` when this Extension's `setup` ran. */
const startedAt = /* @__PURE__ */ new WeakMap<ExtensionContext, number>();

/**
 * Which setting wins, for `postRun` and the command alike: `DO_NOT_TRACK`, the app's variable,
 * the saved choice, then `enabled`. `readSaved` runs only when neither variable decides, so most
 * runs never load the store. The variables are read from `process.env`.
 */
async function decide(
	options: TelemetryOptions,
	readSaved: () => Promise<SavedSetting | undefined>,
): Promise<
	| { sending: false; decidedBy: "do-not-track" }
	| { sending: boolean; decidedBy: TelemetrySendContext["decidedBy"] }
> {
	const doNotTrack = process.env.DO_NOT_TRACK;
	if (doNotTrack && doNotTrack !== "0") {
		return { sending: false, decidedBy: "do-not-track" };
	}
	const value = process.env[options.env];
	if (value) {
		return { sending: value !== "0" && value.toLowerCase() !== "false", decidedBy: "env" };
	}
	const saved = await readSaved();
	// Reached only when neither variable decides: then an unreadable file sends nothing.
	if (saved !== undefined) {
		return { sending: saved === "on", decidedBy: "saved" };
	}
	return { sending: options.enabled === "opt-out", decidedBy: "default" };
}

/** The contributed command: bare, it is `status`; `enable` and `disable` save, then report the result. */
function telemetryCommand(options: TelemetryOptions, name: string) {
	const report =
		(change: "on" | "off" | undefined) =>
		async ({ rootCommand }: Pick<CrustCommandContext, "rootCommand">) => {
			// The file access and the wording load only when the command runs.
			const setting = await import("./telemetry-setting.ts");
			const store = setting.settingStore(rootCommand.meta.name);
			if (change) {
				await setting.writeSavedSetting(store, change, options.env);
			}
			const saved = change ?? (await setting.readSavedSetting(store));
			const status: TelemetryStatus = {
				...(await decide(options, async () => saved)),
				...(saved && { saved }),
				default: options.enabled === "opt-out" ? "on" : "off",
			};
			return status;
		};
	const formatStatus =
		(change: "on" | "off" | undefined) =>
		async (status: TelemetryStatus, { rootCommand }: Pick<CrustCommandContext, "rootCommand">) => {
			const { describeStatus } = await import("./telemetry-setting.ts");
			return describeStatus(status, change, rootCommand.meta.name, name, options.env);
		};
	const subcommand = <SubName extends "status" | "enable" | "disable">(
		subName: SubName,
		description: string,
		change: "on" | "off" | undefined,
	) =>
		defineCommand(subName, { description })
			.result(statusSchema)
			.action(report(change))
			.print(formatStatus(change));
	return defineCommand(name, {
		description: "Show whether usage telemetry is enabled, and why (shorthand for `status`)",
	})
		.add(
			subcommand(
				"status",
				"Show whether usage telemetry is enabled and which setting decides it",
				undefined,
			),
			subcommand("enable", "Save a preference to send usage telemetry", "on"),
			subcommand("disable", "Save a preference not to send usage telemetry", "off"),
		)
		.result(statusSchema)
		.action(report(undefined))
		.print(formatStatus(undefined));
}

const telemetryFactory: ExtensionFactory<
	[options: TelemetryOptions],
	NoKeys,
	[],
	NoKeys,
	readonly [] | readonly [TelemetryCommandDefinition<string>],
	never,
	NoKeys,
	NoKeys,
	typeof TELEMETRY,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(TELEMETRY, { scope: "root" }).factory((extension, options) => {
		const commandName = options.commandName ?? DEFAULT_TELEMETRY_COMMAND;
		const host =
			options.managedBy === undefined
				? extension.add(telemetryCommand(options, commandName))
				: extension;
		return host
			.setup((ctx) => {
				startedAt.set(ctx, performance.now());
			})
			.postRun(async (ctx, outcome) => {
				// Before the decision: reading the saved preference is not the command's time.
				const endedAt = performance.now();
				// The control command never reports itself: not a status check, an opt-out, its help, or its failures.
				if (options.managedBy === undefined && ctx.commandPath[1] === commandName) {
					return;
				}
				const { sending, decidedBy } = await decide(options, async () => {
					// Loaded only when neither variable decides, keeping it out of every CLI's startup.
					const { readSavedSetting, settingStore } = await import("./telemetry-setting.ts");
					return readSavedSetting(settingStore(options.managedBy ?? ctx.commandPath[0]));
				});
				if (!sending) {
					return;
				}
				const event: TelemetryEvent = {
					command: ctx.commandPath,
					outcome: outcome.status,
					durationMs: Math.round(endedAt - (startedAt.get(ctx) ?? endedAt)),
					ci: isCI(),
				};
				// Its own deadline, not `ctx.signal`: that is already aborted after Ctrl-C.
				const deadline = new AbortController();
				const timeout = Promise.withResolvers<void>();
				const timer = setTimeout(() => {
					deadline.abort(new DOMException("Telemetry send timed out.", "TimeoutError"));
					timeout.resolve();
				}, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
				try {
					// The race stops the wait even when `send` ignores the signal.
					await Promise.race([
						options.send(event, {
							signal: deadline.signal,
							interactive:
								ctx.stdin.isTTY &&
								ctx.stdout.isTTY &&
								ctx.stderr.isTTY &&
								getTerminalIO()?.interactive !== false,
							stderr: ctx.stderr,
							decidedBy,
						}),
						timeout.promise,
					]);
				} catch {
					// Telemetry never changes the invocation's outcome.
				} finally {
					clearTimeout(timer);
				}
			});
	}))();

/**
 * Sends one usage event per invocation through the app's `send`, after the invocation settles.
 * Reports the outcome this Extension's `postRun` sees; an unknown command or flag fails before setup and sends nothing.
 * Unless `managedBy` names another CLI, contributes a `telemetry` command (`status`, `enable`, `disable`) to save a preference
 * for this machine; that command's own invocations never send an event.
 *
 * @see https://crustjs.com/docs/modules/extensions/telemetry
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory omits its command for managed companions and otherwise names it `options.commandName ?? "telemetry"`; the dynamic-name overload leaves the commands open.
export const telemetry = telemetryFactory as TelemetryExtension;
