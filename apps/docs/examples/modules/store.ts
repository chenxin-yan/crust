//#region store
import { configDir, createStore } from "@crustjs/store";

const store = createStore({
	dirPath: configDir("crust-store-example"),
	name: "settings",
	fields: {
		theme: { type: "string", default: "light" },
		verbose: { type: "boolean", default: false },
	},
});
const initial = await store.read(); // { theme: "light", verbose: false }
await store.write({ theme: "dark", verbose: false });
await store.reset();
console.log(initial);
//#endregion

import { join } from "node:path";

import { CrustStoreError, fileLock, stateDir, strictLock, withLock } from "@crustjs/store";
import { lockedFile, strictFile } from "@crustjs/store/file";

//#region lock
const settings = createStore({
	dirPath: configDir("my-cli"),
	name: "settings",
	fields: {
		theme: { type: "string", default: "light" },
		verbose: { type: "boolean", default: false },
	},
	lock: fileLock(),
});
await settings.patch({ verbose: true });
await settings.update((current) => ({ ...current, theme: "dark" }));
//#endregion

//#region file
// A document whose format this package owns; every process that writes it takes its lock.
const shared = lockedFile({ dirPath: configDir("my-cli"), name: "shared" });
const held = await shared.read(); // the file's object, or undefined
await shared.patch({ theme: "dark", legacy: undefined }); // set these keys; undefined removes one
// The next whole document, decided from the file under its lock; undefined writes nothing.
await shared.update((current) =>
	current === undefined ? undefined : { ...current, runs: Number(current.runs ?? 0) + 1 },
);
console.log(held);

// Private, never taken from a process that may still run.
const secrets = strictFile({ dirPath: stateDir("my-cli"), name: "secrets", timeoutMs: 10_000 });
await secrets.remove();
//#endregion

//#region safe-read
const preference = createStore({
	dirPath: configDir("my-cli"),
	name: "telemetry",
	fields: { telemetry: { type: "string", choices: ["on", "off"], required: true } },
});
const saved = await preference.safeRead();
if (saved.status === "missing") {
	console.log("The user has not chosen yet.");
} else if (saved.status === "valid") {
	console.log(saved.config.telemetry); // "on" | "off"
} else {
	console.error(saved.error.message);
}
//#endregion

//#region validate
const ports = createStore({
	dirPath: configDir("my-cli"),
	name: "ports",
	fields: {
		port: {
			type: "number",
			default: 3000,
			validate(value) {
				if (value < 1 || value > 65_535) {
					throw new Error("Port must be 1-65535");
				}
			},
		},
	},
});
await ports.read();
//#endregion

//#region strict
const credentials = createStore({
	dirPath: stateDir("my-cli"),
	name: "credentials",
	fields: { token: { type: "string" } },
	lock: strictLock(),
});
try {
	await credentials.patch({ token: "abc" }, { signal: AbortSignal.timeout(60_000) });
} catch (error) {
	if (error instanceof CrustStoreError && error.is("LOCK")) {
		console.error(error.details.manualStep);
	}
	throw error;
}

// A lock on a path with no store document, for work that spans several steps.
await withLock(join(stateDir("my-cli"), "refresh-default"), async () => {
	await credentials.update((current) => ({ ...current, token: "def" }));
});
//#endregion
