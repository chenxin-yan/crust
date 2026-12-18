/**
 * @module-tag windows
 * @module-tag macos
 */
// The real OS keyring, through Bun.secrets and @napi-rs/keyring, in subprocesses with a hard
// deadline. Each run uses a throwaway app name as the keyring service and deletes its entry.
// macOS and Windows must have a keyring, and so must CI's Linux job, which starts one (ci.yml).
// Another Linux host may have none: then the result must be the plaintext fallback within the
// keyring deadline, never a hang.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { defined } from "./helpers.ts";

const script = join(import.meta.dirname, "fixtures", "keyring.ts");

/** One step the fixture printed: its fields, and the milliseconds since the fixture started. */
interface Step extends JsonObject {
	ms: number;
}

function step(line: string): Step {
	const value = parseJsonText(line);
	if (!isJsonObject(value) || typeof value.ms !== "number") {
		throw new Error(`The fixture printed a line that is not a step: ${line}`);
	}
	return { ...value, ms: value.ms };
}

/** One run of the fixture under `runtime`, with its own state directory `root`: its steps, merged. */
function run(runtime: string, mode: string, app: string, root: string): JsonObject {
	const result = spawnSync(runtime, [script, mode, app], {
		encoding: "utf8",
		timeout: 30_000,
		env: { ...process.env, XDG_STATE_HOME: root, LOCALAPPDATA: root },
	});
	expect(result.error).toBeUndefined();
	expect(result.stderr).toBe("");
	const merged: JsonObject = {};
	// One JSON line per step; the keyring deadline is 5 seconds per call.
	for (const line of result.stdout.trim().split("\n").map(step)) {
		expect(line.ms).toBeLessThan(12_000);
		Object.assign(merged, line);
	}
	return merged;
}

/** The keyring kind the store of a run reported: `file` when the host has no keyring. */
function kindOf(report: JsonObject): string {
	const { status } = report;
	if (!isJsonObject(status) || typeof status.kind !== "string") {
		throw new Error(`The fixture reported no store status: ${JSON.stringify(report)}`);
	}
	return status.kind;
}

/**
 * The lines one run of the fixture printed before it exited or was killed at `killMs`: a
 * keyring that waits for a person (macOS asking to allow another program) never lets it exit.
 */
async function runBounded(runtime: string, args: Array<string>, root: string, killMs: number) {
	const child = spawn(runtime, [script, ...args], {
		env: { ...process.env, XDG_STATE_HOME: root, LOCALAPPDATA: root },
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	let errors = "";
	child.stdout.on("data", (chunk: Buffer) => (out += chunk));
	child.stderr.on("data", (chunk: Buffer) => (errors += chunk));
	const kill = setTimeout(() => child.kill("SIGKILL"), killMs);
	if (child.exitCode === null && child.signalCode === null) {
		await once(child, "exit");
	}
	clearTimeout(kill);
	expect(errors).toBe("");
	return out.trim().split("\n").filter(Boolean).map(step);
}

/** The Windows Credential Manager listing of the credential whose target contains `target`. */
function credential(target: string): string | undefined {
	const listing = spawnSync("cmdkey", ["/list"], { encoding: "utf8" }).stdout;
	return listing.split(/\r?\n\s*\r?\n/).find((block) => block.includes(target));
}

/** What a reader may answer, off macOS, for a login that another runtime stored under `kind`. */
function crossRuntimeAnswers(kind: string): Array<string> {
	if (kind === "file") {
		return ["CONFORMANCE_AT"];
	}
	if (process.platform === "win32") {
		return ["login-required:key-other-keyring"];
	}
	// Linux: Bun.secrets also needs libsecret, which a host with a Secret Service may lack.
	return ["login-required:key-other-keyring", "credential-key:unreadable"];
}

// Whether a host has a keyring is known only once the fixture asked for it, so each outcome is
// a test of its own that skips itself on a host with the other.
describe.each(["node", "bun"])("on %s", (runtime) => {
	const app = `crust-auth-test-${crypto.randomUUID()}`;
	let root = "";
	let kind = "file";
	let login: JsonObject = {};
	let read: JsonObject = {};
	const fixture = (mode: string, own = root) => run(runtime, mode, app, own);

	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "crust-auth-"));
		login = fixture("login");
		kind = kindOf(login);
		read = fixture("read");
	}, 120_000);

	afterAll(() => {
		if (kind !== "file") {
			fixture("delete");
		}
		rmSync(root, { recursive: true, force: true });
	}, 60_000);

	it("round-trips the login through another process", () => {
		expect(read.value).toBe("CONFORMANCE_AT");
	});

	it("with a keyring, creates the key once and reuses it in another process", (context) => {
		context.skip(kind === "file", "This host has no keyring.");
		expect(kind).toBe(runtime === "bun" ? "bun-secrets" : "napi-keyring");
		expect(login.warnings).toEqual([]);
		expect(login.status).toEqual({
			kind,
			encryption: "aes-256-gcm",
			keyReadable: true,
			plaintextRecords: 0,
		});
		expect(read.status).toMatchObject({ keyReadable: true });
	});

	it.runIf(process.platform === "win32" && runtime === "bun")(
		"with a keyring, keeps the key on this machine",
		(context) => {
			context.skip(kind === "file", "This host has no keyring.");
			// Bun 1.4.3+ honors persist: "local"; the CI's Bun is newer.
			expect(credential(`${app}/credentials-key`)).toContain("Local machine persistence");
		},
	);

	it("without a keyring, falls back within the deadline", (context) => {
		context.skip(kind !== "file", "This host has a keyring.");
		expect(process.platform).toBe("linux");
		// A fallback on CI means its keyring did not start, and the keyring tests above skipped.
		expect(process.env.GITHUB_ACTIONS).toBeUndefined();
		expect(login.warnings).toEqual([{ code: "plaintext-storage" }]);
		expect(login.status).toMatchObject({ encryption: "plaintext", plaintextRecords: 1 });
		const strictRoot = mkdtempSync(join(tmpdir(), "crust-auth-"));
		try {
			expect(fixture("strict", strictRoot).outcome).toBe("credential-key:unavailable");
		} finally {
			rmSync(strictRoot, { recursive: true, force: true });
		}
	}, 120_000);
});

describe.each([
	["node", "bun"],
	["bun", "node"],
])("a login stored under %s, read under %s", (writer, reader) => {
	let root = "";
	let app = "";
	let kind = "file";

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "crust-auth-"));
		app = `crust-auth-test-${crypto.randomUUID()}`;
		kind = "file";
		kind = kindOf(run(writer, "login", app, root));
	}, 60_000);

	afterEach(() => {
		// Only the writer created an item; the reader only reads.
		if (kind !== "file") {
			run(writer, "delete", app, root);
		}
		rmSync(root, { recursive: true, force: true });
	}, 60_000);

	it.runIf(process.platform === "darwin")(
		"on macOS reads it or fails with the key error at the deadline, writing nothing",
		async () => {
			// One Keychain item, created by the writer: macOS asks a person to allow the reader,
			// and on this headless host nobody answers. The read must still end at its deadline.
			const file = readFileSync(join(root, app, "credentials.json"), "utf8");
			const lines = await runBounded(reader, ["read", app, "2000"], root, 15_000);
			// The fixture started; a missing result below then means the read never settled.
			expect(lines[0]).toMatchObject({ started: "read" });
			const result = lines.find((line) => "value" in line);
			expect(result, `no result before the kill; printed: ${JSON.stringify(lines)}`).toBeDefined();
			const { value, ms } = defined(result, "a result line");
			expect(["CONFORMANCE_AT", "credential-key:unreadable"]).toContain(value);
			expect(ms).toBeLessThan(5000);
			expect(readFileSync(join(root, app, "credentials.json"), "utf8")).toBe(file);
			// The writer's key is still there and still the file's: nothing replaced it.
			expect(run(writer, "read", app, root).value).toBe("CONFORMANCE_AT");
		},
		120_000,
	);

	it.skipIf(process.platform === "darwin")(
		"elsewhere it asks for a login, or reads the file when the host has no keyring",
		() => {
			expect(crossRuntimeAnswers(kind)).toContain(run(reader, "read", app, root).value);
		},
		120_000,
	);
});
