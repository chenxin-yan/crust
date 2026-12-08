// ────────────────────────────────────────────────────────────────────────────
// @crustjs/extensions — Telemetry's saved preference (loaded only when it is read or the command runs)
// ────────────────────────────────────────────────────────────────────────────

import { configDir, createStore } from "@crustjs/store";

/** What the `telemetry` command prints under `--json` and returns as its result. */
export interface TelemetryStatus {
	/** Whether an invocation settling now, with this environment, would send its event. */
	readonly sending: boolean;
	/** The first setting that decides: `DO_NOT_TRACK`, the app's variable, the saved choice, or `enabled`. */
	readonly decidedBy: "do-not-track" | "env" | "saved" | "default";
	/** The saved choice; `"unreadable"` when the file cannot be read, absent when nothing is saved. */
	readonly saved?: SavedSetting;
	/** `"on"` under `"opt-out"`, `"off"` under `"opt-in"`. */
	readonly default: "on" | "off";
}

export type SavedSetting = "on" | "off" | "unreadable";

/** The store whose file is `file`: one required choice, replaced whole, so it takes no lock. */
function settingStore(file: string) {
	const pathModule = process.getBuiltinModule("node:path");
	return createStore({
		dirPath: pathModule.dirname(file),
		name: pathModule.basename(file, ".json"),
		access: "private",
		// Older versions ignore a key they do not know and reject a value they do not know. So a
		// later format that narrows what "on" allows must change this value, never add a key:
		// only then does an older CLI stop sending.
		fields: { telemetry: { type: "string", choices: ["on", "off"], required: true } },
	});
}

/** The preference file, or why its directory could not be resolved. */
export function settingFile(appName: string): string | Error {
	try {
		// configDir rejects path separators; encodeURIComponent is injective, so distinct names never collide.
		const dir = configDir(encodeURIComponent(appName));
		return process.getBuiltinModule("node:path").join(dir, "telemetry.json");
	} catch (error) {
		return error instanceof Error ? error : new Error(String(error));
	}
}

/**
 * One read decides: no entry is nothing saved; a file the store rejects (no `telemetry` key, a
 * value other than `"on"` or `"off"`, not a JSON object, a link to nothing, unreadable) is
 * `"unreadable"`. A key this version does not know beside a valid choice is ignored. Never throws.
 */
export async function readSavedSetting(file: string | Error): Promise<SavedSetting | undefined> {
	if (file instanceof Error) {
		return "unreadable";
	}
	try {
		const saved = await settingStore(file).safeRead();
		if (saved.status === "missing") {
			return undefined;
		}
		return saved.status === "valid" ? saved.config.telemetry : "unreadable";
	} catch {
		return "unreadable";
	}
}

/**
 * Replaces the preference atomically through the store, so a reader sees the old or the new
 * choice. The file is private, and so is a directory the write creates; an existing one keeps its
 * mode. Throws a message for the user that nothing was saved.
 */
export async function writeSavedSetting(
	file: string | Error,
	setting: "on" | "off",
	env: string,
): Promise<void> {
	const instead =
		setting === "on"
			? `Set ${env}=1 to turn telemetry on without a saved preference. DO_NOT_TRACK still turns it off.`
			: `Set ${env}=0 to turn telemetry off without a saved preference.`;
	if (file instanceof Error) {
		throw new Error(
			`Could not save the telemetry preference: ${file.message.replace(/\.?$/, ".")}\n${instead}`,
			{ cause: file },
		);
	}
	try {
		await settingStore(file).write({ telemetry: setting });
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`Could not save the telemetry preference to ${file}: ${reason}\n${instead}`, {
			cause: error,
		});
	}
}

/**
 * The text the command prints: what holds for this run, then what is saved. `change` is the choice
 * `enable` or `disable` just saved; `cli` is the command as configured (`acme telemetry`). A variable
 * is named, never its value.
 */
export function describeStatus(
	status: TelemetryStatus,
	change: "on" | "off" | undefined,
	cli: string,
	env: string,
	file: string | Error,
): string {
	const state = status.sending ? "on" : "off";
	const variable = status.decidedBy === "do-not-track" ? "DO_NOT_TRACK" : env;
	if (change !== undefined) {
		const saved = `Saved telemetry preference: ${change}.`;
		return status.sending === (change === "on")
			? saved
			: `${saved}\nTelemetry stays ${state} for this run because ${variable} is set.`;
	}
	const toggle = `Turn it ${status.sending ? "off" : "on"} with: ${cli} ${status.sending ? "disable" : "enable"}`;
	const repair =
		file instanceof Error
			? file.message.replace(/\.?$/, ".")
			: `Run "${cli} enable" or "${cli} disable" to rewrite ${file}.`;
	switch (status.decidedBy) {
		case "default":
			return `Telemetry is ${state} (the default). ${toggle}`;
		case "saved":
			return status.saved === "unreadable"
				? `Telemetry is off: the saved preference could not be read.\n${repair}`
				: `Telemetry is ${state} (saved preference). ${toggle}`;
		default: {
			const run =
				status.decidedBy === "env"
					? `Telemetry is ${state} for this run because ${variable} is set.`
					: `Telemetry is off because ${variable} is set.`;
			if (status.saved === undefined) {
				return run;
			}
			return status.saved === "unreadable"
				? `${run}\nThe saved preference could not be read. ${repair}`
				: `${run}\nThe saved preference is ${status.saved}.`;
		}
	}
}
