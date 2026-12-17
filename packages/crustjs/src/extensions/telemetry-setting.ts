import type { Store } from "@crustjs/store";
import { configDir, createStore } from "@crustjs/store";

import type { SavedSetting, TelemetryStatus } from "./telemetry.ts";

type SettingStore = Store<{ telemetry: "on" | "off" }> | Error;

/** The preference store, or why its directory could not be resolved. */
export function settingStore(appName: string): SettingStore {
	try {
		return createStore({
			// configDir rejects path separators; encodeURIComponent keeps distinct names distinct.
			dirPath: configDir(encodeURIComponent(appName)),
			name: "telemetry",
			access: "private",
			// Older versions ignore a key they do not know and reject a value they do not know. So a
			// later format that narrows what "on" allows must change this value, never add a key:
			// only then does an older CLI stop sending.
			fields: { telemetry: { type: "string", choices: ["on", "off"], required: true } },
		});
	} catch (error) {
		return error instanceof Error ? error : new Error(String(error));
	}
}

/**
 * One read decides: no entry is nothing saved; a file the store rejects (no `telemetry` key, a
 * value other than `"on"` or `"off"`, not a JSON object, a link to nothing, unreadable) is
 * `"unreadable"`. A key this version does not know beside a valid choice is ignored. Never throws.
 */
export async function readSavedSetting(store: SettingStore): Promise<SavedSetting | undefined> {
	if (store instanceof Error) {
		return "unreadable";
	}
	try {
		const saved = await store.safeRead();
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
	store: SettingStore,
	setting: "on" | "off",
	env: string,
): Promise<void> {
	const instead =
		setting === "on"
			? `Set ${env}=1 to turn telemetry on without a saved preference. DO_NOT_TRACK still turns it off.`
			: `Set ${env}=0 to turn telemetry off without a saved preference.`;
	if (store instanceof Error) {
		throw new Error(
			`Could not save the telemetry preference: ${store.message.replace(/\.?$/, ".")}\n${instead}`,
			{ cause: store },
		);
	}
	try {
		await store.write({ telemetry: setting });
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Could not save the telemetry preference to ${store.filePath}: ${reason}\n${instead}`,
			{
				cause: error,
			},
		);
	}
}

/**
 * The text the command prints: what holds for this run, then what is saved. `change` is the choice
 * `enable` or `disable` just saved; `command` is its configured name. A variable
 * is named, never its value.
 */
export function describeStatus(
	status: TelemetryStatus,
	change: "on" | "off" | undefined,
	appName: string,
	command: string,
	env: string,
): string {
	const cli = `${appName} ${command}`;
	const state = status.sending ? "on" : "off";
	const variable = status.decidedBy === "do-not-track" ? "DO_NOT_TRACK" : env;
	if (change !== undefined) {
		const saved = `Saved telemetry preference: ${change}.`;
		return status.sending === (change === "on")
			? saved
			: `${saved}\nTelemetry stays ${state} for this run because ${variable} is set.`;
	}
	const toggle = `Turn it ${status.sending ? "off" : "on"} with: ${cli} ${status.sending ? "disable" : "enable"}`;
	const repair = () => {
		const store = settingStore(appName);
		return store instanceof Error
			? store.message.replace(/\.?$/, ".")
			: `Run "${cli} enable" or "${cli} disable" to rewrite ${store.filePath}.`;
	};
	switch (status.decidedBy) {
		case "default":
			return `Telemetry is ${state} (the default). ${toggle}`;
		case "saved":
			return status.saved === "unreadable"
				? `Telemetry is off: the saved preference could not be read.\n${repair()}`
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
				? `${run}\nThe saved preference could not be read. ${repair()}`
				: `${run}\nThe saved preference is ${status.saved}.`;
		}
	}
}
