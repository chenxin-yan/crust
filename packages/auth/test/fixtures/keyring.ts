// A child process for test/credentials/keyring.conformance.test.ts, run under Node and Bun with a state
// directory and a throwaway app name (the keyring service) of its own, on the real OS keyring:
// Every run first prints `{ started: <mode> }`. Then:
// - `login <app>`: logs in with the keyring on; prints the store's status, warnings and time;
// - `read <app> [deadline ms]`: prints the stored login's access token (or the error's code and
//   reason) with the time, then on a second line the status with the time;
// - `strict <app>`: logs in with `strict`; prints "ok" or the error code and reason;
// - `delete <app>`: deletes the app's keyring entry.
import { keyrings } from "../../src/keyring.ts";
import { createTokenSource, credentialStore, defineServers } from "../../src/oauth.ts";
import type { AuthWarning, CredentialStoreStatus, KeyringOptions } from "../../src/types.ts";
import { codeOf, reasonOf } from "../support/shared.ts";

const [mode, appArg, deadlineMs] = process.argv.slice(2);
if (mode === undefined || appArg === undefined) {
	throw new Error("usage: keyring.ts <mode> <app> [deadline ms]");
}
// A const of its own: the functions below are hoisted above the check that narrows `appArg`.
const app = appArg;
if (deadlineMs !== undefined) {
	keyrings.deadlineMs = Number(deadlineMs);
}
const issuer = "https://as.example";
const warnings: Array<AuthWarning> = [];

function sourceFor(keyring: KeyringOptions) {
	const store = credentialStore({ app, keyring });
	const source = createTokenSource({
		config: defineServers({ servers: [{ issuer, clientId: "cli" }] }),
		identity: { issuer, clientId: "cli", apiOrigins: ["https://api.example"] },
		store,
	});
	return { store, source };
}

async function login(keyring: KeyringOptions) {
	const { store, source } = sourceFor(keyring);
	await (
		await source.beginLogin()
	).commit({
		accessToken: "CONFORMANCE_AT",
		refreshToken: "CONFORMANCE_RT",
		tokenType: "Bearer",
		expiresAt: undefined,
		scope: undefined,
	});
	return store;
}

/** What one step prints, beside its time. */
interface Step {
	started?: string;
	status?: CredentialStoreStatus;
	warnings?: Array<AuthWarning>;
	value?: string;
	outcome?: string;
	deleted?: boolean;
}

const started = performance.now();
const report = (fields: Step) =>
	console.log(JSON.stringify({ ...fields, ms: Math.round(performance.now() - started) }));

// Printed before any keyring call, so a run that prints nothing more is known to be stuck in one.
report({ started: mode });

if (mode === "login") {
	const store = await login({ onWarning: (warning) => warnings.push(warning) });
	report({ status: await store.status(), warnings });
} else if (mode === "read") {
	const { store, source } = sourceFor({});
	const value = await source.get().then(
		(token) => token.value,
		(error: unknown) => `${codeOf(error)}:${reasonOf(error)}`,
	);
	report({ value });
	report({ status: await store.status() });
} else if (mode === "strict") {
	try {
		await login({ strict: true });
		report({ outcome: "ok" });
	} catch (error) {
		report({ outcome: `${codeOf(error)}:${reasonOf(error)}` });
	}
} else if (mode === "delete") {
	interface BunSecrets {
		delete(options: { service: string; name: string }): Promise<boolean>;
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Node's types declare no `Bun` global; this describes the optional one Bun provides.
	const secrets = (globalThis as { Bun?: { secrets?: BunSecrets } }).Bun?.secrets;
	if (secrets) {
		await secrets.delete({ service: app, name: "credentials-key" });
	} else {
		const { AsyncEntry } = await import("@napi-rs/keyring");
		await new AsyncEntry(app, "credentials-key", {
			linux: { store: "secret-service" },
		}).deletePassword();
	}
	report({ deleted: true });
}
