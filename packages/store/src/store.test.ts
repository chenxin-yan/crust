/**
 * @module-tag windows
 * @module-tag macos
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
	chmod,
	lstat,
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	stat,
	symlink,
	truncate,
	utimes,
	writeFile,
} from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { CrustStoreError } from "./errors.ts";
import { fileLock, strictLock } from "./locked-store.ts";
import type { StoreLock } from "./store-lock.ts";
import { createStore } from "./store.ts";
import type { FieldsDef, StoreFileObject } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Test helpers
// ────────────────────────────────────────────────────────────────────────────

let tempDir: string;

beforeEach(async () => {
	tempDir = join(tmpdir(), `crust-store-test-${randomUUID()}`);
	await mkdir(tempDir, { recursive: true });
});

afterEach(async () => {
	await rm(tempDir, { recursive: true, force: true });
});

const BASIC_FIELDS = {
	theme: { type: "string", default: "light" },
	verbose: { type: "boolean", default: false },
} as const satisfies FieldsDef;

const VALIDATED_FIELDS = {
	port: {
		type: "number",
		default: 3000,
		validate: (v: number) => {
			if (v < 1 || v > 65_535) {
				throw new Error("port must be 1-65535");
			}
		},
	},
	host: { type: "string", default: "localhost" },
} as const satisfies FieldsDef;

// ────────────────────────────────────────────────────────────────────────────
// createStore — factory
// ────────────────────────────────────────────────────────────────────────────

describe("createStore", () => {
	// POSIX-only: Windows ignores Unix permission bits (it uses ACLs).
	it.skipIf(process.platform === "win32")(
		"should persist a private store as owner-only",
		async () => {
			const store = createStore({
				dirPath: tempDir,
				name: "auth",
				fields: BASIC_FIELDS,
				access: "private",
				lock: fileLock(),
			});

			const previous = process.umask(0o000);
			try {
				await store.write({ theme: "dark", verbose: true });
				await store.patch({ theme: "light" });
			} finally {
				process.umask(previous);
			}

			const { mode } = await stat(join(tempDir, "auth.json"));
			expect(mode & 0o777).toBe(0o600);
		},
	);

	it("keeps the field definitions it was created with", async () => {
		const seen: Array<string> = [];
		const fields = {
			name: { type: "string", validate: (value: string) => void seen.push(value) },
		} as const;
		const store = createStore({ dirPath: tempDir, name: "config", fields, lock: fileLock() });
		// Replacing the caller's definition afterwards does not reconfigure the store.
		Object.assign(fields, { name: { type: "number" } });
		expect(await store.write({ name: "a" })).toEqual({ name: "a" });
		expect(seen).toEqual(["a"]);
	});

	it("keeps a definition's members that live on its prototype", async () => {
		class Region {
			readonly type = "string";
			validate(value: string): void {
				if (value === "bad") {
					throw new Error("not a region");
				}
			}
		}
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { region: new Region() },
			lock: fileLock(),
		});

		await expect(store.write({ region: "bad" })).rejects.toMatchObject({ code: "VALIDATION" });
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// read
// ────────────────────────────────────────────────────────────────────────────

describe("store.read", () => {
	it.each([
		["string", JSON.stringify("invalid root")],
		["number", "42"],
		["array", "[]"],
		["null", "null"],
	])("should throw PARSE error when persisted JSON root is a %s", async (_kind, content) => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, content);

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: BASIC_FIELDS,
			lock: fileLock(),
		});

		await expect(store.read()).rejects.toMatchObject({ name: "CrustStoreError", code: "PARSE" });
	});

	it("should run field validators on read", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ port: 0, host: "localhost" }));

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: VALIDATED_FIELDS,
			lock: fileLock(),
		});

		await expect(store.read()).rejects.toMatchObject({
			name: "CrustStoreError",
			code: "VALIDATION",
			details: { operation: "read", issues: [{ path: "port" }] },
		});
	});

	it("should skip validation for undefined optional fields", async () => {
		const fields = {
			token: {
				type: "string",
				validate: () => {
					throw new Error("should not be called");
				},
			},
		} as const satisfies FieldsDef;

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields,
			lock: fileLock(),
		});

		// Should not throw — token is undefined, validation is skipped
		const result = await store.read();
		expect(result.token).toBeUndefined();
	});

	it("should coerce persisted number, boolean and array element strings on read", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(
			filePath,
			JSON.stringify({ retries: "42", enabled: "true", ports: ["3000", "8080"] }),
		);

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				retries: { type: "number", default: 0 },
				enabled: { type: "boolean", default: false },
				ports: { type: "number", array: true, default: [] },
			},
			lock: fileLock(),
		});

		expect(await store.read()).toEqual({ retries: 42, enabled: true, ports: [3000, 8080] });
	});

	it.each([
		["true", true],
		["1", true],
		["false", false],
		["0", false],
	])("converts persisted %j to %j for a boolean field", async (text, value) => {
		await writeFile(join(tempDir, "config.json"), JSON.stringify({ on: text, all: [text] }));
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { on: { type: "boolean" }, all: { type: "boolean", array: true } },
			lock: fileLock(),
		});

		expect(await store.read()).toEqual({ on: value, all: [value] });
	});

	it.each(["yes", "off", "", "TRUE"])(
		"rejects persisted %j for a boolean field, on read and on write",
		async (text) => {
			await writeFile(join(tempDir, "config.json"), JSON.stringify({ on: text, all: [text] }));
			const store = createStore({
				dirPath: tempDir,
				name: "config",
				fields: { on: { type: "boolean" }, all: { type: "boolean", array: true } },
				lock: fileLock(),
			});

			const issues = [
				{ message: "Expected boolean", path: "on" },
				{ message: "Expected boolean[]", path: "all" },
			];
			await expect(store.read()).rejects.toMatchObject({ details: { issues } });
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- text where the fields are boolean, which the types reject, to check a write refuses what a read does
			await expect(store.write({ on: text, all: [text] } as never)).rejects.toMatchObject({
				code: "VALIDATION",
				details: { issues },
			});
		},
	);

	it.each(["abc", "", "  "])("should reject persisted %j for a number field", async (port) => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ port }));

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { port: { type: "number" } },
			lock: fileLock(),
		});

		await expect(store.read()).rejects.toMatchObject({
			code: "VALIDATION",
			details: {
				operation: "read",
				issues: [{ path: "port" }],
			},
		});
	});

	it.each([
		["a non-array value", "not-an-array"],
		["an element with the wrong type", ["valid", 1]],
	])("should reject %s for an array field", async (_case, tags) => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ tags }));

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { tags: { type: "string", array: true } },
			lock: fileLock(),
		});

		await expect(store.read()).rejects.toMatchObject({
			code: "VALIDATION",
			details: {
				operation: "read",
				issues: [{ message: "Expected string[]", path: "tags" }],
			},
		});
	});

	it("names the file of a value that fails validation", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ port: "x" }));
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { port: { type: "number" } },
			lock: fileLock(),
		});

		const error = await store.read().catch((error_: unknown) => error_);
		expect(error).toMatchObject({ code: "VALIDATION", details: { path: filePath } });
		if (!(error instanceof Error)) {
			throw new Error("Expected read() to reject with an Error");
		}
		expect(error.message).toContain(filePath);
	});

	it("rejects a value outside choices, for a scalar and for each array item", async () => {
		await writeFile(
			join(tempDir, "config.json"),
			JSON.stringify({ region: "mars", tags: ["a", "z"] }),
		);
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				region: { type: "string", choices: ["us", "eu"] },
				tags: { type: "string", array: true, choices: ["a", "b"] },
			},
			lock: fileLock(),
		});

		await expect(store.read()).rejects.toMatchObject({
			code: "VALIDATION",
			details: {
				issues: [
					{ message: "Expected one of: us, eu", path: "region" },
					{ message: "Expected one of: a, b", path: "tags" },
				],
			},
		});
		await expect(store.patch({ region: "eu", tags: ["b"] })).resolves.toEqual({
			region: "eu",
			tags: ["b"],
		});
	});

	it("rejects a default outside choices at definition", () => {
		expect(() =>
			createStore({
				dirPath: tempDir,
				name: "config",
				fields: { region: { type: "string", choices: ["us"], default: "eu" } },
				lock: fileLock(),
			}),
		).toThrow(expect.objectContaining({ code: "DEFINITION" }));
	});

	it("rejects an array a validator changed in place to hold a value outside choices", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				regions: {
					type: "string",
					array: true,
					choices: ["us"],
					validate: (items: Array<string>) => {
						items.push("mars");
					},
				},
			},
			lock: fileLock(),
		});

		await expect(store.write({ regions: ["us"] })).rejects.toMatchObject({
			code: "VALIDATION",
			details: { issues: [{ message: "Expected one of: us", path: "regions" }] },
		});
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});

	it("rejects a validate transform outside choices on write", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				region: { type: "string", choices: ["us", "eu"], validate: () => ({ value: "mars" }) },
			},
			lock: fileLock(),
		});

		await expect(store.write({ region: "us" })).rejects.toMatchObject({
			code: "VALIDATION",
			details: { issues: [{ message: "Expected one of: us, eu", path: "region" }] },
		});
	});
});

// ────────────────────────────────────────────────────────────────────────────
// the file a store reads
// ────────────────────────────────────────────────────────────────────────────

const blobStore = () =>
	createStore({
		dirPath: tempDir,
		name: "config",
		fields: { blob: { type: "string" } },
		lock: fileLock(),
	});
/** A `blob` whose file, as the store writes it, is `bytes` long. */
const blobOf = (bytes: number) =>
	"x".repeat(bytes - `${JSON.stringify({ blob: "" }, null, "\t")}\n`.length);

describe("the store file", () => {
	const MiB16 = 16 * 1024 * 1024;

	it("reads and writes a file of exactly 16 MiB", async () => {
		const store = blobStore();
		await store.write({ blob: blobOf(MiB16) });

		expect((await stat(join(tempDir, "config.json"))).size).toBe(MiB16);
		expect((await store.read()).blob).toHaveLength(blobOf(MiB16).length);
	});

	it("refuses a write over 16 MiB and keeps the file it would replace", async () => {
		const store = blobStore();
		await store.write({ blob: "old" });
		const filePath = join(tempDir, "config.json");

		const error = await store.patch({ blob: blobOf(MiB16 + 1) }).catch((error_: unknown) => error_);
		expect(error).toMatchObject({
			code: "VALIDATION",
			details: { path: filePath, operation: "patch" },
		});
		if (!(error instanceof Error)) {
			throw new Error("Expected patch() to reject with an Error");
		}
		expect(error.message).toContain(filePath);
		expect(error.message).toContain("16 MiB");
		expect(await store.read()).toEqual({ blob: "old" });
		expect(await readdir(tempDir)).toEqual(["config.json"]);
	});

	it("write() keeps a file over 16 MiB byte for byte: unread is not corrupt", async () => {
		const filePath = join(tempDir, "config.json");
		const text = JSON.stringify({ blob: "kept", newer: blobOf(MiB16 + 1) });
		await writeFile(filePath, text);
		const store = blobStore();

		await expect(store.write({ blob: "small" })).rejects.toMatchObject({ code: "PATH" });
		await expect(store.patch({ blob: "small" })).rejects.toMatchObject({ code: "PATH" });
		await expect(store.update(() => ({ blob: "small" }))).rejects.toMatchObject({ code: "PATH" });
		expect(await readFile(filePath, "utf8")).toBe(text);
	});

	it("stops at the limit instead of reading a huge file", async () => {
		// Sparse: 4 GiB on paper, nothing on disk. Reading it whole would fail, not answer PATH.
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, "");
		await truncate(filePath, 4 * 1024 ** 3);

		await expect(blobStore().read()).rejects.toMatchObject({
			code: "PATH",
			message: `Store file is larger than 16 MiB: ${filePath}`,
			details: { path: filePath },
		});
	});

	it("ignores a leading byte order mark", async () => {
		await writeFile(join(tempDir, "config.json"), `\uFEFF${JSON.stringify({ blob: "bom" })}`);

		expect(await blobStore().read()).toEqual({ blob: "bom" });
	});

	it("refuses a directory at the store path", async () => {
		const filePath = join(tempDir, "config.json");
		await mkdir(filePath);

		await expect(blobStore().read()).rejects.toMatchObject({
			code: "PATH",
			message: `Store file is not a regular file: ${filePath}`,
			details: { path: filePath },
		});
	});

	// POSIX-only: Windows has no FIFOs, and a symbolic link needs a privilege there.
	it.skipIf(process.platform === "win32")(
		"refuses a FIFO at once instead of waiting for a writer",
		async () => {
			const filePath = join(tempDir, "config.json");
			execFileSync("mkfifo", [filePath]);

			await expect(blobStore().read()).rejects.toMatchObject({
				code: "PATH",
				message: `Store file is not a regular file: ${filePath}`,
			});
		},
		2000,
	);

	it.skipIf(process.platform === "win32")(
		"reads a regular file through a symbolic link",
		async () => {
			const target = join(tempDir, "target.json");
			await writeFile(target, JSON.stringify({ blob: "linked" }));
			await symlink(target, join(tempDir, "config.json"));

			expect(await blobStore().read()).toEqual({ blob: "linked" });
		},
	);
});

// ────────────────────────────────────────────────────────────────────────────
// format
// ────────────────────────────────────────────────────────────────────────────

describe("format", () => {
	/** A `key = value` file, standing in for a TOML or INI package: every value is text. */
	const lines = {
		extension: "conf",
		parse: (text: string) =>
			Object.fromEntries(
				text
					.split("\n")
					.filter((line) => line !== "")
					.map((line) => {
						const at = line.indexOf(" = ");
						if (at === -1) {
							throw new Error(`not a setting: ${line}`);
						}
						return [line.slice(0, at), line.slice(at + 3)] as const;
					}),
			),
		stringify: (document: StoreFileObject) =>
			Object.entries(document)
				.map(([key, value]) => `${key} = ${String(value)}\n`)
				.join(""),
	};
	const confStore = () =>
		createStore({
			dirPath: tempDir,
			name: "state",
			fields: { region: { type: "string" }, runs: { type: "number", default: 0 } },
			format: lines,
			lock: fileLock(),
		});

	it("reads and writes <name>.<extension> through the format's parse and stringify", async () => {
		const store = confStore();
		await store.patch({ region: "eu" });
		await store.update((state) => ({ ...state, runs: state.runs + 1 }));

		// The file's own text, whatever order the keys are in.
		const text = await readFile(join(tempDir, "state.conf"), "utf8");
		expect(text.split("\n").toSorted()).toEqual(["", "region = eu", "runs = 1"]);
		// The file holds text; a number field converts it as for a JSON string.
		expect(await store.read()).toEqual({ region: "eu", runs: 1 });
		expect(existsSync(join(tempDir, "state.json"))).toBe(false);
	});

	it("keeps an unset field out of the document it gives stringify", async () => {
		const store = confStore();
		await store.patch({ region: "eu" });
		await store.patch({ region: undefined });

		expect(await readFile(join(tempDir, "state.conf"), "utf8")).toBe("runs = 0\n");
	});

	it("rejects a file its parse throws on, and one that does not hold an object", async () => {
		const path = join(tempDir, "state.conf");
		await writeFile(path, "nonsense");
		await expect(confStore().read()).rejects.toMatchObject({
			code: "PARSE",
			message: `Malformed store file: ${path}`,
		});

		const list = createStore({
			dirPath: tempDir,
			name: "state",
			fields: {},
			format: { ...lines, parse: () => ["a"] },
			lock: fileLock(),
		});
		await expect(list.read()).rejects.toMatchObject({
			code: "PARSE",
			message: `Expected an object in store file: ${path}`,
		});
	});

	it("checks the root an async parse resolves to, and leaves the file as it was", async () => {
		const path = join(tempDir, "state.conf");
		await writeFile(path, "region = eu\n");
		const store = createStore({
			dirPath: tempDir,
			name: "state",
			fields: { region: { type: "string" } },
			format: { ...lines, parse: async () => [] },
			lock: fileLock(),
		});
		const notAnObject = { code: "PARSE", message: `Expected an object in store file: ${path}` };

		await expect(store.read()).rejects.toMatchObject(notAnObject);
		await expect(store.patch({ region: "us" })).rejects.toMatchObject(notAnObject);
		expect(await readFile(path, "utf8")).toBe("region = eu\n");
	});

	it("treats a rejected async parse as a malformed file, which write() may replace", async () => {
		const path = join(tempDir, "state.conf");
		await writeFile(path, "nonsense");
		const store = createStore({
			dirPath: tempDir,
			name: "state",
			fields: { region: { type: "string" } },
			format: { ...lines, parse: async (text: string) => lines.parse(text) },
			lock: fileLock(),
		});

		await expect(store.read()).rejects.toMatchObject({
			code: "PARSE",
			message: `Malformed store file: ${path}`,
		});
		await store.write({ region: "us" });
		expect(await readFile(path, "utf8")).toBe("region = us\n");
	});

	it("keeps the format's messages for a format whose parse is JSON.parse", async () => {
		const path = join(tempDir, "state.cfg");
		const json = createStore({
			dirPath: tempDir,
			name: "state",
			fields: {},
			format: { extension: "cfg", parse: JSON.parse, stringify: JSON.stringify },
			lock: fileLock(),
		});
		await writeFile(path, "{ nonsense");
		await expect(json.read()).rejects.toMatchObject({
			message: `Malformed JSON in store file: ${path}`,
		});
		await writeFile(path, "[]");
		await expect(json.read()).rejects.toMatchObject({
			message: `Expected an object in store file: ${path}`,
		});
	});

	it("carries a key it does not declare to stringify as parse returned it", async () => {
		const when = new Date(0);
		let written: StoreFileObject | undefined;
		const store = createStore({
			dirPath: tempDir,
			name: "state",
			fields: { region: { type: "string" } },
			format: {
				extension: "conf",
				parse: () => ({ region: "eu", when }),
				stringify: (document) => {
					written = document;
					return "region = us\n";
				},
			},
			lock: fileLock(),
		});
		await writeFile(join(tempDir, "state.conf"), "region = eu\n");
		await store.patch({ region: "us" });
		expect(written?.when).toBe(when);
	});

	it("reads a raw field as the format parsed it, which need not be JSON", async () => {
		const when = new Date(0);
		const store = createStore({
			dirPath: tempDir,
			name: "state",
			fields: { when: { raw: true } },
			format: { ...lines, parse: () => ({ when }) },
			lock: fileLock(),
		});
		await writeFile(join(tempDir, "state.conf"), "when = then\n");
		expect((await store.read()).when).toBe(when);
	});

	it("rejects a file its parse returns undefined for, and leaves it as it is", async () => {
		const path = join(tempDir, "state.conf");
		await writeFile(path, "region = eu\n");
		const store = createStore({
			dirPath: tempDir,
			name: "state",
			fields: { region: { type: "string" } },
			format: { ...lines, parse: () => undefined },
			lock: fileLock(),
		});
		await expect(store.read()).rejects.toMatchObject({ code: "PARSE" });
		await expect(store.patch({ region: "us" })).rejects.toMatchObject({ code: "PARSE" });
		expect(await readFile(path, "utf8")).toBe("region = eu\n");
	});

	it.each(["", ".conf", "a/b", String.raw`a\b`])("refuses the extension %j", (extension) => {
		expect(() =>
			createStore({
				dirPath: tempDir,
				name: "state",
				fields: {},
				format: { ...lines, extension },
				lock: fileLock(),
			}),
		).toThrow(expect.objectContaining({ code: "PATH" }));
	});

	const lockNamed = (name: string, extension: string) => () =>
		createStore({
			dirPath: tempDir,
			name,
			fields: {},
			format: { ...lines, extension },
			lock: fileLock(),
		});

	// Another store's lock (`notes.json.lock`): a writer removes an old one, and a strict lock
	// waits on a `.recover` file.
	it.each([
		["notes", "json.lock"],
		["notes", "json.LOCK"],
		["notes", "json.lock.recover"],
		["notes.conf", "lock"],
	])("refuses the name %j with the extension %j, a lock file's name", (name, extension) => {
		expect(lockNamed(name, extension)).toThrow(expect.objectContaining({ code: "PATH" }));
	});

	// Windows drops trailing dots and spaces from a file name, and `:` names a stream of the file.
	it.each([
		["notes", "json.lock. "],
		["notes", "json.lock:$DATA"],
		["notes", "json.lock::$DATA"],
	])(
		"refuses on Windows the name %j with the extension %j, a lock file's name",
		(name, extension) => {
			const platform = process.platform;
			Object.defineProperty(process, "platform", { value: "win32" });
			try {
				expect(lockNamed(name, extension)).toThrow(expect.objectContaining({ code: "PATH" }));
			} finally {
				Object.defineProperty(process, "platform", { value: platform });
			}
		},
	);

	it.skipIf(process.platform === "win32")(
		"accepts a name with a trailing dot or space after .lock where it is a file of its own",
		() => {
			expect(lockNamed("notes", "json.lock. ")).not.toThrow();
		},
	);
});

const rawStore = () =>
	createStore({
		dirPath: tempDir,
		name: "config",
		fields: { extra: { raw: true } },
		lock: fileLock(),
	});

describe("raw fields", () => {
	it("reads the value as the file holds it, with no default or check", async () => {
		expect(await rawStore().read()).toEqual({ extra: undefined });
		await writeFile(join(tempDir, "config.json"), JSON.stringify({ extra: { a: [1, "x"] } }));
		expect(await rawStore().read()).toEqual({ extra: { a: [1, "x"] } });
	});

	it("writes any value JSON keeps, removes the key on undefined, and refuses the rest", async () => {
		const store = rawStore();
		await store.patch({ extra: ["a", 2] });
		expect(JSON.parse(await readFile(join(tempDir, "config.json"), "utf8"))).toEqual({
			extra: ["a", 2],
		});
		await store.patch({ extra: undefined });
		expect(await readFile(join(tempDir, "config.json"), "utf8")).toBe("{}\n");
		await expect(store.patch({ extra: Number.NaN })).rejects.toMatchObject({
			code: "VALIDATION",
		});
		expect(await readFile(join(tempDir, "config.json"), "utf8")).toBe("{}\n");
	});

	it.each([
		["schema", { raw: true, schema: z.string() }],
		["type", { raw: true, type: "string" }],
		["array", { raw: true, array: true }],
		["default", { raw: true, default: "x" }],
		["validate", { raw: true, validate: () => {} }],
		["choices", { raw: true, choices: ["a"] }],
	])("refuses a raw field with %s", (option, def) => {
		const fields: FieldsDef = {};
		Object.assign(fields, { extra: def });
		expect(() =>
			// @ts-expect-error -- a widened FieldsDef may hold a schema whose output is not JSON data
			createStore({ dirPath: tempDir, name: "config", fields, lock: fileLock() }),
		).toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				message: `field "extra" mixes "raw" with "${option}" — a raw field keeps the value as the file holds it`,
			}),
		);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// write
// ────────────────────────────────────────────────────────────────────────────

describe("store.write", () => {
	it("should produce tab-indented JSON ending in a newline", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: BASIC_FIELDS,
			lock: fileLock(),
		});
		await store.write({ theme: "dark", verbose: true });

		const raw = await readFile(join(tempDir, "config.json"), "utf8");
		expect(raw).toBe(`${JSON.stringify({ theme: "dark", verbose: true }, null, "\t")}\n`);
	});

	it("keeps the file's key order, with new keys after it", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ verbose: true, other: 1, theme: "dark" }));
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: BASIC_FIELDS,
			lock: fileLock(),
		});
		const keys = async () => {
			const document = parseJsonText(await readFile(filePath, "utf8"));
			if (!isJsonObject(document)) {
				throw new Error(`Expected a JSON object in ${filePath}`);
			}
			return Object.keys(document);
		};

		await store.patch({ theme: "light" });
		expect(await keys()).toEqual(["verbose", "other", "theme"]);
		await store.update((current) => ({ ...current, theme: "dark" }));
		expect(await keys()).toEqual(["verbose", "other", "theme"]);
		await store.write({ theme: "dark", verbose: false });
		expect(await keys()).toEqual(["verbose", "other", "theme"]);
		await writeFile(filePath, JSON.stringify({ verbose: true }));
		await store.patch({ theme: "light" });
		expect(await keys()).toEqual(["verbose", "theme"]);
	});

	it("should run field validators on write", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: VALIDATED_FIELDS,
			lock: fileLock(),
		});

		await expect(store.write({ port: 99_999, host: "localhost" })).rejects.toMatchObject({
			name: "CrustStoreError",
			code: "VALIDATION",
			details: {
				operation: "write",
				issues: [{ path: "port", message: "port must be 1-65535" }],
			},
		});
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});

	it("should coerce values before running field validators on write", async () => {
		const fields = {
			port: {
				type: "number",
				default: 3000,
				validate: (v: number) => {
					expect(v).toBe(8080);
					if (v < 1 || v > 65_535) {
						throw new Error("invalid port");
					}
				},
			},
		} as const satisfies FieldsDef;

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields,
			lock: fileLock(),
		});

		const malformedConfig: { port: number } = JSON.parse('{"port":"8080"}');
		await store.write(malformedConfig);

		const raw = await readFile(join(tempDir, "config.json"), "utf8");
		expect(JSON.parse(raw)).toEqual({ port: 8080 });
	});
});

// ────────────────────────────────────────────────────────────────────────────
// update
// ────────────────────────────────────────────────────────────────────────────

describe("store.update", () => {
	it("resolves schema coercion and nested defaults before the updater", async () => {
		const filePath = join(tempDir, "config.json");
		const raw = JSON.stringify({ count: "42", payload: {} });
		await writeFile(filePath, raw);
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				count: { schema: z.coerce.number() },
				payload: { schema: z.object({ name: z.string().default("anonymous") }) },
			},
			lock: fileLock(),
		});
		const expected = { count: 42, payload: { name: "anonymous" } };
		expect(await store.read()).toEqual(expected);
		expect(await readFile(filePath, "utf8")).toBe(raw);
		const updated = await store.update((current) => {
			expect(current).toEqual(expected);
			return current;
		});
		expect(updated).toEqual(await store.read());
	});

	it("never calls an updater with missing required or invalid persisted state", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { token: { schema: z.string() }, count: { type: "number", default: 0 } },
			lock: fileLock(),
		});
		let calls = 0;
		const update = () =>
			store.update((current) => {
				calls++;
				return { ...current, token: "repaired", count: 1 };
			});
		await expect(update()).rejects.toMatchObject({ code: "VALIDATION" });
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
		const raw = JSON.stringify({ token: "ok", count: "invalid" });
		await writeFile(join(tempDir, "config.json"), raw);
		await expect(update()).rejects.toMatchObject({ code: "VALIDATION" });
		expect(calls).toBe(0);
		expect(await readFile(join(tempDir, "config.json"), "utf8")).toBe(raw);
		// Patch can repair state without exposing it as a typed callback input.
		expect(await store.patch({ count: 1 })).toEqual(await store.read());
	});

	it("calls the updater with a config whose field is named then, not awaiting it", async () => {
		// A schema whose output is a function, as JavaScript may pass.
		const fields: FieldsDef = {
			// oxlint-disable-next-line unicorn/no-thenable -- a field named `then` is the case under test.
			then: {
				schema: {
					"~standard": { version: 1, vendor: "test", validate: () => ({ value: () => {} }) },
				},
			},
		};
		const store = createStore<FieldsDef, StoreLock>({
			dirPath: tempDir,
			name: "config",
			// @ts-expect-error -- a widened FieldsDef may hold a schema whose output is not JSON data
			fields,
			lock: fileLock(),
		});
		await expect(
			store.update(() => {
				throw new Error("the updater ran");
			}),
		).rejects.toThrow("the updater ran");
	}, 10_000);
});

// ────────────────────────────────────────────────────────────────────────────
// patch
// ────────────────────────────────────────────────────────────────────────────

describe("store.patch", () => {
	it("rejects undefined defaulted core fields but preserves genuinely optional fields", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				enabled: { type: "boolean", default: true },
				token: { type: "string" },
				optional: { schema: z.string().optional() },
			},
			lock: fileLock(),
		});
		// @ts-expect-error -- runtime regression for input the types reject.
		await expect(store.patch({ enabled: undefined })).rejects.toMatchObject({
			code: "VALIDATION",
			details: { operation: "patch", issues: [{ path: "enabled" }] },
		});
		const invalid = Object.assign(
			{ enabled: true, token: undefined, optional: undefined },
			{ enabled: undefined },
		);
		await expect(store.write(invalid)).rejects.toMatchObject({ code: "VALIDATION" });
		await expect(store.update(() => invalid)).rejects.toMatchObject({ code: "VALIDATION" });
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
		const patched = await store.patch({ token: undefined, optional: undefined });
		expect(patched).toEqual(await store.read());
		expect(patched.enabled).toBe(true);
		expect(patched.token).toBeUndefined();

		const required = createStore({
			dirPath: tempDir,
			name: "required",
			fields: { token: { schema: z.string() } },
			lock: fileLock(),
		});
		// @ts-expect-error -- runtime regression for input the types reject.
		await expect(required.patch({ token: undefined })).rejects.toMatchObject({
			code: "VALIDATION",
		});
	});

	it("should preserve schema defaults when patching another field", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: {
				theme: { schema: z.enum(["light", "dark"]).default("light") },
				verbose: { type: "boolean", default: false },
			},
			lock: fileLock(),
		});

		await expect(store.patch({ verbose: true })).resolves.toEqual({
			theme: "light",
			verbose: true,
		});
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Full lifecycle integration
// ────────────────────────────────────────────────────────────────────────────

describe("store lifecycle", () => {
	it("should support full read → write → update → patch → reset cycle", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: BASIC_FIELDS,
			lock: fileLock(),
		});

		expect(await store.read()).toEqual({ theme: "light", verbose: false });

		await store.write({ theme: "dark", verbose: true });
		expect(await store.read()).toEqual({ theme: "dark", verbose: true });

		await store.update((c) => ({ ...c, verbose: false }));
		expect(await store.read()).toEqual({ theme: "dark", verbose: false });

		await store.patch({ theme: "solarized" });
		expect(await store.read()).toEqual({ theme: "solarized", verbose: false });

		await store.reset();
		expect(await store.read()).toEqual({ theme: "light", verbose: false });
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Field validation
// ────────────────────────────────────────────────────────────────────────────

describe("field validation", () => {
	it("should collect multiple validation issues", async () => {
		const fields = {
			port: {
				type: "number",
				default: 3000,
				validate: (v: number) => {
					if (v < 1) {
						throw new Error("port too low");
					}
				},
			},
			host: {
				type: "string",
				default: "localhost",
				validate: (v: string) => {
					if (v === "") {
						throw new Error("host required");
					}
				},
			},
		} as const satisfies FieldsDef;

		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields,
			lock: fileLock(),
		});

		await expect(store.write({ port: 0, host: "" })).rejects.toMatchObject({
			name: "CrustStoreError",
			code: "VALIDATION",
			details: { issues: [{ path: "port" }, { path: "host" }] },
		});
	});

	it("should reject non-finite mutation values before persistence", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { amount: { type: "number", default: 0 } },
			lock: fileLock(),
		});

		await expect(store.write({ amount: Number.NaN })).rejects.toMatchObject({
			code: "VALIDATION",
			details: { operation: "write" },
		});
		await expect(store.update(() => ({ amount: Number.POSITIVE_INFINITY }))).rejects.toMatchObject({
			code: "VALIDATION",
			details: { operation: "update" },
		});
		const malformedPatch: { amount?: number } = JSON.parse('{"amount":"Infinity"}');
		await expect(store.patch(malformedPatch)).rejects.toMatchObject({
			code: "VALIDATION",
			details: { operation: "patch" },
		});
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});
});

// ─────────────────────────────────────────────────────────────────────────
// Schema-driven transform persistence + read-stability guard
// ─────────────────────────────────────────────────────────────────────────
//
// Closes the command/store asymmetry: schema transforms (e.g.
// `z.string().transform(s => s.trim())`) MUST persist on write/update/
// patch operations. Reads resolve schema output without writing to disk.
// A write-time read-stability guard rejects cross-type transforms
// whose output would fail the schema's own re-validation on the next
// read.

describe("schema transform persistence", () => {
	it("materializes transformed schema defaults from missing persisted values", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { count: { schema: z.string().default("123").transform(Number) } },
			lock: fileLock(),
		});

		await expect(store.read()).resolves.toEqual({ count: 123 });
	});

	it("rejects schema definitions mixed with defaults or validators", () => {
		for (const field of [
			{ schema: z.string(), default: "x" },
			{ schema: z.string(), validate: () => {} },
		]) {
			const malformedFields: FieldsDef = {};
			Object.assign(malformedFields, { name: field });
			expect(() =>
				createStore({
					dirPath: tempDir,
					name: "config",
					// @ts-expect-error -- a widened FieldsDef may hold a schema whose output is not JSON data
					fields: malformedFields,
					lock: fileLock(),
				}),
			).toThrow(expect.objectContaining({ name: "CrustStoreError", code: "DEFINITION" }));
		}
	});

	it("persists Zod transform output on write (trim example)", async () => {
		const fields = {
			name: { schema: z.string().transform((s) => s.trim()) },
		} as const satisfies FieldsDef;

		const store = createStore({ dirPath: tempDir, name: "config", fields, lock: fileLock() });

		const persisted = await store.write({ name: "  hi  " });

		expect(persisted).toEqual({ name: "hi" });
		expect(persisted).toEqual(await store.read());
		const filePath = join(tempDir, "config.json");
		const raw = await readFile(filePath, "utf8");
		expect(JSON.parse(raw)).toEqual(persisted);
	});

	// Schema output is resolved in memory, never written by read().
	it("read transforms without changing the pre-seeded file", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ name: "  hi  " }));

		const fields = {
			name: { schema: z.string().transform((s) => s.trim()) },
		} as const satisfies FieldsDef;

		const store = createStore({ dirPath: tempDir, name: "config", fields, lock: fileLock() });

		const result = await store.read();
		expect(result.name).toBe("hi");

		const rawAfter = await readFile(filePath, "utf8");
		expect(JSON.parse(rawAfter)).toEqual({ name: "  hi  " });
	});

	// Cross-type transform (string → number) succeeds the first
	// validation but its output fails the schema on re-validation — must
	// surface as `read-unstable transform` at write time and never touch
	// disk.
	it("rejects read-unstable cross-type transform at write time", async () => {
		const fields = {
			x: { schema: z.string().transform((s) => s.length) },
		} as const satisfies FieldsDef;

		const store = createStore({ dirPath: tempDir, name: "config", fields, lock: fileLock() });

		const malformedConfig: { x: number } = JSON.parse('{"x":"hello"}');
		await expect(store.write(malformedConfig)).rejects.toMatchObject({
			name: "CrustStoreError",
			code: "VALIDATION",
			details: {
				operation: "write",
				issues: [{ path: "x", message: expect.stringContaining("read-unstable transform") }],
			},
		});

		// Nothing should have been persisted.
		const filePath = join(tempDir, "config.json");
		expect(existsSync(filePath)).toBe(false);
	});

	// Regression: an array schema whose elements transform (e.g.
	// `z.array(z.string().transform(s => s.trim()))`) must still persist
	// the transformed array — the structural compare must accept the
	// recheck output as stable when contents match by value.
	it("persists Zod array-of-transforms output on write", async () => {
		const fields = {
			tags: { schema: z.array(z.string().transform((s) => s.trim())) },
		} as const satisfies FieldsDef;

		const store = createStore({ dirPath: tempDir, name: "config", fields, lock: fileLock() });

		await store.write({ tags: ["  a  ", "b "] });

		const filePath = join(tempDir, "config.json");
		const raw = await readFile(filePath, "utf8");
		expect(JSON.parse(raw)).toEqual({ tags: ["a", "b"] });
	});
});

describe("JSON serialization stability", () => {
	it("rejects schema values that JSON serialization would corrupt", async () => {
		// z.custom accepts NaN, which the built-in number check never sees.
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { amount: { schema: z.custom<number>(() => true) } },
			lock: fileLock(),
		});

		await expect(store.write({ amount: Number.NaN })).rejects.toMatchObject({
			code: "VALIDATION",
			details: { operation: "write", issues: [{ path: "amount" }] },
		});
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});

	it("normalizes cyclic serialization failures to field-scoped VALIDATION errors", async () => {
		interface Recursive {
			self: Recursive;
		}
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { payload: { schema: z.custom<Recursive>(() => true).optional() } },
			lock: fileLock(),
		});
		const cyclic: Recursive = JSON.parse("{}");
		cyclic.self = cyclic;
		for (const mutate of [
			() => store.write({ payload: cyclic }),
			() => store.patch({ payload: cyclic }),
			() => store.update(() => ({ payload: cyclic })),
		]) {
			const result = mutate();
			await expect(result).rejects.toBeInstanceOf(CrustStoreError);
			await expect(result).rejects.toMatchObject({
				code: "VALIDATION",
				details: { issues: [{ path: "payload" }] },
			});
		}
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});
});

describe("core validator transform type enforcement", () => {
	it("rejects core transforms that leave the declared type", async () => {
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			// JSON.parse hides the wrong-typed output — a JS caller can return any JSON value.
			fields: { name: { type: "string", validate: () => ({ value: JSON.parse("1") }) } },
			lock: fileLock(),
		});

		await expect(store.write({ name: "hi" })).rejects.toMatchObject({
			code: "VALIDATION",
			details: {
				operation: "write",
				issues: [{ message: "Expected string", path: "name" }],
			},
		});
		expect(existsSync(join(tempDir, "config.json"))).toBe(false);
	});

	it("keeps core callback transforms mutation-only", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ name: "  hi  " }));
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: { name: { type: "string", validate: (value) => ({ value: value.trim() }) } },
			lock: fileLock(),
		});
		expect(await store.read()).toEqual({ name: "  hi  " });
		const patched = await store.patch({});
		expect(patched).toEqual({ name: "hi" });
		expect(patched).toEqual(await store.read());
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Own-property document semantics
// ────────────────────────────────────────────────────────────────────────────

describe("Object.prototype key names", () => {
	const PROTO_KEYS_JSON = '{"constructor":"kept","toString":"t","__proto__":{"a":1}}';

	it("patch preserves unknown prototype-named keys on disk by default", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, PROTO_KEYS_JSON);
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: BASIC_FIELDS,
			lock: fileLock(),
		});

		const patched = await store.patch({ theme: "dark" });

		expect(Object.getPrototypeOf(patched)).toBe(Object.prototype);
		expect(Object.entries(patched)).toEqual([
			["theme", "dark"],
			["verbose", false],
		]);
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual(
			JSON.parse(
				'{"constructor":"kept","toString":"t","__proto__":{"a":1},"theme":"dark","verbose":false}',
			),
		);
	});

	for (const pruneUnknown of [true, false]) {
		it(`reads, validates, and patches declared prototype-named fields (pruneUnknown: ${pruneUnknown})`, async () => {
			const filePath = join(tempDir, "config.json");
			const store = createStore({
				dirPath: tempDir,
				name: "config",
				pruneUnknown,
				fields: {
					constructor: { type: "string", default: "c" },
					toString: { type: "number", default: 1 },
					["__proto__"]: { type: "boolean", default: false },
				},
				lock: fileLock(),
			});

			const initial = await store.read();
			expect(Object.getPrototypeOf(initial)).toBe(Object.prototype);
			expect(Object.entries(initial)).toEqual([
				["constructor", "c"],
				["toString", 1],
				["__proto__", false],
			]);

			// Persisted strings are coerced by declared type, including the `__proto__` field.
			// TypeScript sees inherited `toString` on object literals, so the patch names both.
			await writeFile(filePath, '{"__proto__":"true"}');
			const patched = await store.patch({ constructor: "x", toString: 2 });
			expect(Object.entries(patched)).toEqual([
				["constructor", "x"],
				["toString", 2],
				["__proto__", true],
			]);
			expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual(
				JSON.parse('{"constructor":"x","toString":2,"__proto__":true}'),
			);
			expect(Object.entries(await store.read())).toEqual(Object.entries(patched));
		});
	}

	for (const name of ["constructor", "toString", "__proto__"]) {
		for (const [kind, def] of [
			["core", { type: "string" }],
			["schema", { schema: z.string().optional() }],
		] as const) {
			for (const pruneUnknown of [true, false]) {
				it(`materializes missing optional ${kind} field "${name}" as own undefined (pruneUnknown: ${pruneUnknown})`, async () => {
					const filePath = join(tempDir, "config.json");
					const fields = Object.fromEntries([
						[name, def],
						["token", { type: "string" }],
					] as const);
					const store = createStore({
						dirPath: tempDir,
						name: "config",
						pruneUnknown,
						fields,
						lock: fileLock(),
					});
					const expectMissing = (document: Awaited<ReturnType<typeof store.read>>) => {
						expect(Object.getPrototypeOf(document)).toBe(Object.prototype);
						expect(Object.entries(document)).toEqual([[name, undefined]]);
						// Non-colliding optional fields stay omitted.
						expect(Object.hasOwn(document, "token")).toBe(false);
					};

					expectMissing(await store.read());
					expectMissing(await store.patch({}));
					expectMissing(await store.update((current) => current));
					expectMissing(await store.write({}));
					expect(await readFile(filePath, "utf8")).toBe("{}\n");
					expectMissing(await store.read());

					expect(Object.entries(await store.patch({ [name]: "v" }))).toEqual([[name, "v"]]);
					expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual(
						JSON.parse(`{"${name}":"v"}`),
					);
					expect(Object.entries(await store.read())).toEqual([[name, "v"]]);
				});
			}
		}
	}
});

// ────────────────────────────────────────────────────────────────────────────
// Unknown keys
// ────────────────────────────────────────────────────────────────────────────

describe("unknown persisted keys", () => {
	const NEWER_FIELDS = {
		name: { type: "string" },
		theme: { type: "string" },
	} as const satisfies FieldsDef;
	const OLDER_FIELDS = { name: { type: "string" } } as const satisfies FieldsDef;

	it("survive every mutation by default while read() returns only declared fields", async () => {
		const filePath = join(tempDir, "config.json");
		const newer = createStore({
			dirPath: tempDir,
			name: "config",
			fields: NEWER_FIELDS,
			lock: fileLock(),
		});
		const older = createStore({
			dirPath: tempDir,
			name: "config",
			fields: OLDER_FIELDS,
			lock: fileLock(),
		});
		await newer.write({ name: "Ada", theme: "solarized" });

		expect(await older.read()).toEqual({ name: "Ada" });
		expect(await older.patch({ name: "Ada L." })).toEqual({ name: "Ada L." });
		expect(await older.update((current) => ({ ...current, name: "Ada K." }))).toEqual({
			name: "Ada K.",
		});
		expect(await older.write({ name: "Grace" })).toEqual({ name: "Grace" });

		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({
			name: "Grace",
			theme: "solarized",
		});
		expect(await newer.read()).toEqual({ name: "Grace", theme: "solarized" });
	});

	it("are dropped by the next mutation with pruneUnknown: true", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, JSON.stringify({ name: "Ada", theme: "solarized" }));
		const older = createStore({
			dirPath: tempDir,
			name: "config",
			fields: OLDER_FIELDS,
			pruneUnknown: true,
			lock: fileLock(),
		});

		expect(await older.read()).toEqual({ name: "Ada" });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({
			name: "Ada",
			theme: "solarized",
		});
		await older.patch({ name: "Ada L." });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ name: "Ada L." });
	});

	it("are not written from the state given to a mutation with pruneUnknown: true", async () => {
		const filePath = join(tempDir, "config.json");
		const older = createStore({
			dirPath: tempDir,
			name: "config",
			fields: OLDER_FIELDS,
			pruneUnknown: true,
			lock: fileLock(),
		});
		// A caller past the types, such as JavaScript or a spread of a wider object.
		const extra = { theme: "solarized" };

		await older.write({ name: "Ada", ...extra });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ name: "Ada" });
		await older.patch({ name: "Ada L.", ...extra });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ name: "Ada L." });
		await older.update((current) => ({ ...current, ...extra }));
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ name: "Ada L." });
	});

	it("do not stop write() from replacing a corrupt file", async () => {
		const filePath = join(tempDir, "config.json");
		await writeFile(filePath, "{oops");
		const store = createStore({
			dirPath: tempDir,
			name: "config",
			fields: OLDER_FIELDS,
			lock: fileLock(),
		});

		await expect(store.patch({ name: "x" })).rejects.toMatchObject({
			code: "PARSE",
			message: `Malformed JSON in store file: ${filePath}`,
		});
		await store.write({ name: "Ada" });
		expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ name: "Ada" });
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Serialized mutations and the cross-process lock
// ────────────────────────────────────────────────────────────────────────────

describe("concurrent mutations", () => {
	const COUNTER_FIELDS = { n: { type: "number", default: 0 } } as const satisfies FieldsDef;
	const counter = () =>
		createStore({ dirPath: tempDir, name: "counter", fields: COUNTER_FIELDS, lock: fileLock() });

	it("keeps every overlapping update and patch, across store instances", async () => {
		const a = counter();
		const b = counter();
		await Promise.all(
			Array.from({ length: 10 }, (_, index) =>
				index % 2 === 0
					? a.update((current) => ({ n: current.n + 1 }))
					: b.update((current) => ({ n: current.n + 1 })),
			),
		);
		expect(await a.read()).toEqual({ n: 10 });
		expect(await readdir(tempDir)).toEqual(["counter.json"]);
	});

	it("drops a settled mutation from its queue without reading the written config again", async () => {
		const unhandled: Array<unknown> = [];
		const record = (reason: unknown) => unhandled.push(reason);
		process.on("unhandledRejection", record);
		try {
			const written = await counter().write({ n: 1 });
			// oxlint-disable-next-line unicorn/no-thenable -- the test makes the written config a throwing thenable to catch a second read of it.
			Object.defineProperty(written, "then", {
				get() {
					throw new Error("read again");
				},
			});
			await new Promise((resolve) => {
				setTimeout(resolve, 20);
			});
		} finally {
			process.off("unhandledRejection", record);
		}
		expect(unhandled).toEqual([]);
	});

	it("runs mutations in call order and keeps going after a failure", async () => {
		const store = counter();
		const results = await Promise.allSettled([
			store.write({ n: 1 }),
			store.update((current) => ({ n: current.n * 10 })),
			store.update(() => {
				throw new Error("boom");
			}),
			store.patch({ n: Number.NaN }),
			store.update((current) => ({ n: current.n + 1 })),
			store.reset(),
			store.patch({ n: 7 }),
		]);

		expect(results.map((result) => result.status)).toEqual([
			"fulfilled",
			"fulfilled",
			"rejected",
			"rejected",
			"fulfilled",
			"fulfilled",
			"fulfilled",
		]);
		expect(results[4]).toEqual({ status: "fulfilled", value: { n: 11 } });
		expect(await store.read()).toEqual({ n: 7 });
		expect(await readdir(tempDir)).toEqual(["counter.json"]);
	});

	it("waits for a live lock and takes over a stale one", async () => {
		const lockPath = join(tempDir, "counter.json.lock");
		const store = counter();

		// Another machine's pid says nothing about its process, so its fresh lock is waited on.
		await writeFile(lockPath, JSON.stringify({ pid: 2 ** 31 - 2, host: "elsewhere" }));
		let settled = false;
		const pending = store.patch({ n: 1 }).finally(() => {
			settled = true;
		});
		await new Promise((resolve) => {
			setTimeout(resolve, 50);
		});
		expect(settled).toBe(false);
		await rm(lockPath);
		expect(await pending).toEqual({ n: 1 });

		// A process that no longer exists left its lock behind.
		await writeFile(lockPath, JSON.stringify({ pid: 2 ** 31 - 2, host: hostname() }));
		expect(await store.patch({ n: 2 })).toEqual({ n: 2 });

		// A lock older than the stale threshold is abandoned even when its pid is alive.
		await writeFile(lockPath, JSON.stringify({ pid: process.pid, host: hostname() }));
		const longAgo = new Date(Date.now() - 60_000);
		await utimes(lockPath, longAgo, longAgo);
		expect(await store.patch({ n: 3 })).toEqual({ n: 3 });
		expect(await readdir(tempDir)).toEqual(["counter.json"]);
	});

	// Every owner exits right after releasing, so a waiter can read one owner's pid, find that
	// process gone, and by then be looking at the next owner's lock.
	it("leaves a successor's lock alone when the owner it read has since exited", async () => {
		const lockPath = join(tempDir, "counter.json.lock");
		const gone = 2 ** 31 - 2;
		const successor = JSON.stringify({ pid: process.ppid, host: hostname() });
		await writeFile(lockPath, JSON.stringify({ pid: gone, host: hostname() }));
		const kill = process.kill.bind(process);
		const spy = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
			// The owner released and exited, and a successor took the lock, before this check.
			if (pid === gone) {
				writeFileSync(lockPath, successor);
			}
			return kill(pid, signal);
		});
		let settled = false;
		const pending = counter()
			.patch({ n: 1 })
			.finally(() => {
				settled = true;
			});

		await new Promise((resolve) => {
			setTimeout(resolve, 100);
		});
		spy.mockRestore();
		expect(settled).toBe(false);
		expect(readFileSync(lockPath, "utf8")).toBe(successor);
		await rm(lockPath);
		expect(await pending).toEqual({ n: 1 });
	});

	it("does not remove a lock that another process took over", async () => {
		const lockPath = join(tempDir, "counter.json.lock");
		const other = JSON.stringify({ pid: process.ppid, host: hostname() });
		const store = createStore({
			dirPath: tempDir,
			name: "counter",
			fields: {
				n: {
					type: "number",
					default: 0,
					// Runs inside the lock: another process replaces this mutation's lock.
					validate: () => writeFileSync(lockPath, other),
				},
			},
			lock: fileLock(),
		});

		await store.patch({ n: 1 });

		expect(readFileSync(lockPath, "utf8")).toBe(other);
	});

	it("does not create a missing directory to reset", async () => {
		const dirPath = join(tempDir, "missing");
		await createStore({
			dirPath,
			name: "counter",
			fields: COUNTER_FIELDS,
			lock: fileLock(),
		}).reset();
		expect(existsSync(dirPath)).toBe(false);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Aborting a mutation that waits
// ────────────────────────────────────────────────────────────────────────────

describe("mutation signal", () => {
	const COUNTER_FIELDS = { n: { type: "number", default: 0 } } as const satisfies FieldsDef;

	it.each([false, true])(
		"rejects a mutation queued behind another with the signal's reason (strict: %s)",
		async (strict) => {
			const dirPath = join(tempDir, "private");
			let release!: () => void;
			let entered!: () => void;
			const inside = new Promise<void>((resolve) => {
				entered = resolve;
			});
			const lock = () => (strict ? strictLock() : fileLock());
			const store = createStore({ dirPath, name: "counter", fields: COUNTER_FIELDS, lock: lock() });
			const blocker = createStore({
				dirPath,
				name: "counter",
				lock: lock(),
				fields: {
					n: {
						type: "number",
						default: 0,
						validate: () =>
							new Promise<void>((resolve) => {
								release = resolve;
								entered();
							}),
					},
				},
			});
			const holding = blocker.patch({ n: 1 });
			await inside;
			const controller = new AbortController();
			const queued = store.patch({ n: 2 }, { signal: controller.signal });
			const reason = new Error("stop");

			controller.abort(reason);

			await expect(queued).rejects.toBe(reason);
			await expect(store.reset({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
			release();
			expect(await holding).toEqual({ n: 1 });
			expect(await store.read()).toEqual({ n: 1 });
			expect(await readdir(dirPath)).toEqual(["counter.json"]);
		},
	);

	it("rejects a mutation waiting for another process's lock, leaving it", async () => {
		const lockPath = join(tempDir, "counter.json.lock");
		const foreign = JSON.stringify({ pid: 2 ** 31 - 2, host: "elsewhere" });
		await writeFile(lockPath, foreign);
		const controller = new AbortController();
		const reason = new Error("stop");
		setTimeout(() => controller.abort(reason), 50);

		await expect(
			createStore({
				dirPath: tempDir,
				name: "counter",
				fields: COUNTER_FIELDS,
				lock: fileLock(),
			}).reset({
				signal: controller.signal,
			}),
		).rejects.toBe(reason);
		expect(readFileSync(lockPath, "utf8")).toBe(foreign);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// strict
// ────────────────────────────────────────────────────────────────────────────

describe("strict", () => {
	let dirPath: string;
	beforeEach(() => {
		// A strict store creates its directory owner-only; the test's tempDir is not.
		dirPath = join(tempDir, "private");
	});
	const strictStore = () =>
		createStore({ dirPath, name: "auth", fields: BASIC_FIELDS, lock: strictLock() });

	it("cannot be combined with a non-private access", () => {
		expect(() =>
			createStore({
				dirPath,
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
				access: { file: 0o640 },
			}),
		).toThrow(expect.objectContaining({ code: "DEFINITION" }));
		expect(() =>
			createStore({
				dirPath,
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
				access: "private",
			}),
		).not.toThrow();
	});

	it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
		"rejects a timeout of %s with DEFINITION",
		(timeout) => {
			expect(() => strictLock({ timeout })).toThrow(
				expect.objectContaining({ code: "DEFINITION" }),
			);
		},
	);

	it.skipIf(process.platform === "win32")(
		"writes the file owner-only in a directory it creates owner-only",
		async () => {
			const previous = process.umask(0o000);
			try {
				await strictStore().write({ theme: "dark", verbose: true });
			} finally {
				process.umask(previous);
			}

			expect((await stat(dirPath)).mode & 0o777).toBe(0o700);
			expect((await stat(join(dirPath, "auth.json"))).mode & 0o777).toBe(0o600);
		},
	);

	it.skipIf(process.platform === "win32")(
		"refuses an existing directory others can write to, and creates nothing in it",
		async () => {
			await chmod(tempDir, 0o775);
			const store = createStore({
				dirPath: tempDir,
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
			});

			await expect(store.write({ theme: "dark", verbose: true })).rejects.toMatchObject({
				code: "PATH",
				details: { path: tempDir, reason: "directory" },
			});
			expect(await readdir(tempDir)).toEqual([]);
		},
	);

	// Another user who can write to the directory could plant the file a read would trust.
	it.skipIf(process.platform === "win32")(
		"refuses to read from a directory others can write to",
		async () => {
			await writeFile(join(tempDir, "auth.json"), JSON.stringify({ theme: "planted" }));
			await chmod(tempDir, 0o777);
			const store = createStore({
				dirPath: tempDir,
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
			});

			await expect(store.read()).rejects.toMatchObject({
				code: "PATH",
				details: { path: tempDir, reason: "directory" },
			});
		},
	);

	// A restored backup keeps its 0644: others could read it before a write narrowed it to 0600.
	it.skipIf(process.platform === "win32")(
		"refuses a file group or other users can access, in a directory others can only read",
		async () => {
			const file = join(dirPath, "auth.json");
			await mkdir(dirPath, { mode: 0o755 });
			await chmod(dirPath, 0o755);
			await writeFile(file, JSON.stringify({ theme: "restored" }));
			await chmod(file, 0o644);

			for (const run of [
				() => strictStore().read(),
				() => strictStore().patch({ verbose: true }),
			]) {
				await expect(run()).rejects.toMatchObject({
					code: "PATH",
					details: { path: file, reason: "file" },
				});
			}
			expect(await readFile(file, "utf8")).toBe(JSON.stringify({ theme: "restored" }));
			expect((await stat(file)).mode & 0o777).toBe(0o644);

			// Removing the file reads none of it: a full reset still clears an exposed file.
			await strictStore().reset();
			expect(existsSync(file)).toBe(false);
		},
	);

	// The file read is the one checked: a restore after the path was inspected is not trusted.
	it.skipIf(process.platform === "win32")(
		"refuses a non-private file that replaces the inspected one before the read",
		async () => {
			await strictStore().write({ theme: "dark", verbose: true });
			const file = join(dirPath, "auth.json");
			const restored = join(dirPath, "restored.json");
			await writeFile(restored, JSON.stringify({ theme: "restored" }));
			await chmod(restored, 0o644);
			const fs = process.getBuiltinModule("node:fs/promises");
			const actualLstat = fs.lstat;
			const lstatSpy = vi.spyOn(fs, "lstat").mockImplementation(async (path) => {
				const stats = await actualLstat(path);
				if (String(path) === file && existsSync(restored)) {
					await rename(restored, file);
				}
				return stats;
			});
			try {
				await expect(strictStore().read()).rejects.toMatchObject({
					code: "PATH",
					details: { path: file, reason: "file" },
				});
			} finally {
				lstatSpy.mockRestore();
			}
		},
	);

	it.skipIf(process.platform === "win32")("refuses a file owned by another user", async () => {
		await strictStore().write({ theme: "dark", verbose: true });
		const uid = process.getuid?.() ?? 0;
		// The directory check runs first and must pass: only the opened file answers another owner.
		const file = join(dirPath, "auth.json");
		const fs = process.getBuiltinModule("node:fs/promises");
		const actualOpen = fs.open;
		const openSpy = vi.spyOn(fs, "open").mockImplementation(async (...args) => {
			const handle = await actualOpen(...args);
			if (String(args[0]) === file) {
				const statHandle = handle.stat.bind(handle);
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- FileHandle.stat is overloaded on `bigint`; the double answers the one call the store makes, without options
				handle.stat = (async () =>
					Object.assign(await statHandle(), { uid: uid + 1 })) as typeof handle.stat;
			}
			return handle;
		});
		try {
			await expect(strictStore().read()).rejects.toMatchObject({
				code: "PATH",
				details: { path: file, reason: "file" },
			});
		} finally {
			openSpy.mockRestore();
		}
	});

	// A file restored with another user's owner: a privileged write must not give its own data to them.
	it.skipIf(process.platform === "win32")(
		"keeps the replacement its own when a pruning write replaces another user's file",
		async () => {
			await strictStore().write({ theme: "dark", verbose: true });
			const file = join(dirPath, "auth.json");
			const uid = process.getuid?.() ?? 0;
			const fs = process.getBuiltinModule("node:fs/promises");
			const actualStat = fs.stat;
			const statSpy = vi
				.spyOn(fs, "stat")
				.mockImplementation(async (path) =>
					String(path) === file
						? Object.assign(await actualStat(path), { uid: uid + 1 })
						: actualStat(path),
				);
			// Succeeds as it would for root, so a copied owner would stick.
			const chownSpy = vi.spyOn(fs, "chown").mockResolvedValue(undefined);
			try {
				await createStore({
					dirPath,
					name: "auth",
					fields: BASIC_FIELDS,
					lock: strictLock(),
					pruneUnknown: true,
				}).write({ theme: "light", verbose: false });
				expect(chownSpy).not.toHaveBeenCalled();
			} finally {
				statSpy.mockRestore();
				chownSpy.mockRestore();
			}
			expect(await strictStore().read()).toEqual({ theme: "light", verbose: false });
		},
	);

	// An unprivileged reader cannot open root's 0600 file; what it is still decides the error.
	it.skipIf(process.platform === "win32")(
		"refuses another user's file it cannot open, as it would one it could",
		async () => {
			await strictStore().write({ theme: "dark", verbose: true });
			const file = join(dirPath, "auth.json");
			const uid = process.getuid?.() ?? 0;
			const fs = process.getBuiltinModule("node:fs/promises");
			const actualOpen = fs.open;
			const actualStat = fs.stat;
			const openSpy = vi.spyOn(fs, "open").mockImplementation(async (...args) => {
				if (String(args[0]) === file) {
					throw Object.assign(new Error("EACCES"), { code: "EACCES" });
				}
				return actualOpen(...args);
			});
			const statSpy = vi
				.spyOn(fs, "stat")
				.mockImplementation(async (path) =>
					String(path) === file
						? Object.assign(await actualStat(path), { uid: uid + 1 })
						: actualStat(path),
				);
			try {
				await expect(strictStore().read()).rejects.toMatchObject({
					code: "PATH",
					details: { path: file, reason: "file" },
				});
			} finally {
				openSpy.mockRestore();
				statSpy.mockRestore();
			}
		},
	);

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"reports IO for its own private file it cannot open",
		async () => {
			await strictStore().write({ theme: "dark", verbose: true });
			const file = join(dirPath, "auth.json");
			await chmod(file, 0o000);
			try {
				await expect(strictStore().read()).rejects.toMatchObject({
					code: "IO",
					details: { path: file, operation: "read" },
					cause: { code: "EACCES" },
				});
			} finally {
				await chmod(file, 0o600);
			}
		},
	);

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"reports a read, not a write, when the directory cannot be inspected",
		async () => {
			const locked = join(tempDir, "locked");
			await mkdir(join(locked, "store"), { recursive: true });
			await chmod(locked, 0o000);
			const store = createStore({
				dirPath: join(locked, "store"),
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
			});
			try {
				await expect(store.read()).rejects.toMatchObject({
					code: "IO",
					details: { operation: "read" },
				});
			} finally {
				await chmod(locked, 0o700);
			}
		},
	);

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"reports a delete, not a write, when a reset cannot inspect its directory",
		async () => {
			const locked = join(tempDir, "locked");
			await mkdir(join(locked, "store"), { recursive: true });
			await chmod(locked, 0o000);
			const store = createStore({
				dirPath: join(locked, "store"),
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
			});
			try {
				await expect(store.reset()).rejects.toMatchObject({
					code: "IO",
					details: { operation: "delete" },
				});
			} finally {
				await chmod(locked, 0o700);
			}
		},
	);

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"reports a delete, not a write, when a reset cannot take its lock",
		async () => {
			await mkdir(dirPath, { mode: 0o500 });
			try {
				await expect(strictStore().reset()).rejects.toMatchObject({
					code: "IO",
					details: { operation: "delete" },
				});
			} finally {
				await chmod(dirPath, 0o700);
			}
		},
	);

	it("reads defaults when there is no directory, and creates none", async () => {
		expect(await strictStore().read()).toEqual({ theme: "light", verbose: false });
		expect(existsSync(dirPath)).toBe(false);
	});

	it("does not create a missing directory to reset", async () => {
		await strictStore().reset();
		expect(existsSync(dirPath)).toBe(false);
	});

	it.skipIf(process.platform === "win32")(
		"refuses to reset through a dangling directory link, and creates nothing",
		async () => {
			const target = join(tempDir, "missing-target");
			await symlink(target, dirPath);

			await expect(strictStore().reset()).rejects.toMatchObject({
				code: "PATH",
				details: { path: dirPath, reason: "directory" },
			});
			expect(existsSync(target)).toBe(false);
		},
	);

	describe("a symbolic link at the store file", () => {
		let target: string;
		beforeEach(async () => {
			await strictStore().write({ theme: "dark", verbose: true });
			target = join(tempDir, "target.json");
			await writeFile(target, JSON.stringify({ theme: "light" }));
			await rm(join(dirPath, "auth.json"));
			await symlink(target, join(dirPath, "auth.json"), "file");
		});

		it.each([
			["read", (store: ReturnType<typeof strictStore>) => store.read()],
			["write", (store) => store.write({ theme: "dark", verbose: false })],
			["update", (store) => store.update((current) => current)],
			["patch", (store) => store.patch({ verbose: true })],
			["reset", (store) => store.reset()],
		] satisfies Array<[string, (store: ReturnType<typeof strictStore>) => Promise<object | void>]>)(
			"is refused by %s, which leaves the link and its target alone",
			async (_operation, run) => {
				await expect(run(strictStore())).rejects.toMatchObject({
					code: "PATH",
					details: { path: join(dirPath, "auth.json"), reason: "symlink" },
				});
				expect((await lstat(join(dirPath, "auth.json"))).isSymbolicLink()).toBe(true);
				expect(await readFile(target, "utf8")).toBe(JSON.stringify({ theme: "light" }));
				expect((await readdir(dirPath)).toSorted()).toEqual(["auth.json"]);
			},
		);
	});

	// A junction can only point at a directory; whether lstat reports one as a link is what
	// decides that Windows refuses it rather than failing to read a directory.
	it.runIf(process.platform === "win32")("refuses a junction at the store file", async () => {
		await strictStore().write({ theme: "dark", verbose: true });
		await rm(join(dirPath, "auth.json"));
		const target = join(tempDir, "junction-target");
		await mkdir(target);
		await symlink(target, join(dirPath, "auth.json"), "junction");

		expect((await lstat(join(dirPath, "auth.json"))).isSymbolicLink()).toBe(true);
		await expect(strictStore().read()).rejects.toMatchObject({
			code: "PATH",
			details: { reason: "symlink" },
		});
		await expect(strictStore().write({ theme: "dark", verbose: true })).rejects.toMatchObject({
			code: "PATH",
			details: { reason: "symlink" },
		});
		expect(await readdir(target)).toEqual([]);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// A store without a lock
// ────────────────────────────────────────────────────────────────────────────

const configFile = () => join(tempDir, "config.json");
const prefsFile = () => join(tempDir, "prefs.json");
const plain = () => createStore({ dirPath: tempDir, name: "config", fields: BASIC_FIELDS });

describe("a store without a lock", () => {
	it("has only the operations that replace or read the whole file", () => {
		const store = plain();
		expect(store.filePath).toBe(configFile());
		expect(Object.keys(store).toSorted()).toEqual([
			"filePath",
			"read",
			"reset",
			"safeRead",
			"write",
		]);
	});

	it("refuses a lock it cannot read, so a store asked to lock is never left without one", () => {
		// What a lock from another copy of the package looks like: its code is under another symbol.
		const foreign = { [Symbol("crust.storeLock")]: fileLock() };
		for (const lock of [foreign, {}, true]) {
			expect(() =>
				// @ts-expect-error -- not a lock of this package
				createStore({ dirPath: tempDir, name: "config", fields: BASIC_FIELDS, lock }),
			).toThrow(expect.objectContaining({ code: "DEFINITION" }));
		}
	});

	it("replaces the file with its declared keys, taking no lock", async () => {
		await writeFile(configFile(), JSON.stringify({ other: 1, theme: "light", verbose: false }));
		// A lock another process holds does not delay a write that needs none.
		await writeFile(`${configFile()}.lock`, JSON.stringify({ pid: process.pid, host: hostname() }));

		expect(await plain().write({ theme: "dark", verbose: true })).toEqual({
			theme: "dark",
			verbose: true,
		});

		expect(JSON.parse(await readFile(configFile(), "utf8"))).toEqual({
			theme: "dark",
			verbose: true,
		});
		expect((await readdir(tempDir)).toSorted()).toEqual(["config.json", "config.json.lock"]);
	});

	it("reads only its declared fields, and resets to the defaults", async () => {
		await writeFile(configFile(), JSON.stringify({ theme: "dark", other: 1 }));
		expect(await plain().read()).toEqual({ theme: "dark", verbose: false });

		await plain().reset();
		expect(existsSync(configFile())).toBe(false);
		expect(await plain().read()).toEqual({ theme: "light", verbose: false });
		await expect(plain().reset()).resolves.toBeUndefined();
	});

	it("rejects an invalid write and keeps the file it would replace", async () => {
		await plain().write({ theme: "dark", verbose: true });
		await expect(
			// @ts-expect-error -- a value past the types
			plain().write({ theme: 1, verbose: true }),
		).rejects.toMatchObject({ code: "VALIDATION", details: { operation: "write" } });
		expect(await plain().read()).toEqual({ theme: "dark", verbose: true });
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Required fields
// ────────────────────────────────────────────────────────────────────────────

describe("required fields", () => {
	const FIELDS = {
		mode: { type: "string", choices: ["on", "off"], required: true },
		note: { type: "string" },
	} as const satisfies FieldsDef;
	const prefs = () => createStore({ dirPath: tempDir, name: "prefs", fields: FIELDS });

	it("rejects a file without the field, and no file at all", async () => {
		const missing = { code: "VALIDATION", details: { issues: [{ path: "mode" }] } };
		await expect(prefs().read()).rejects.toMatchObject(missing);
		await writeFile(prefsFile(), "{}");
		await expect(prefs().read()).rejects.toMatchObject(missing);
		await writeFile(prefsFile(), JSON.stringify({ note: "x" }));
		await expect(prefs().read()).rejects.toMatchObject(missing);

		await writeFile(prefsFile(), JSON.stringify({ mode: "on" }));
		expect(await prefs().read()).toEqual({ mode: "on" });
	});

	it("rejects a mutation that leaves the field out", async () => {
		await prefs().write({ mode: "on", note: undefined });
		const locked = createStore({
			dirPath: tempDir,
			name: "prefs",
			fields: FIELDS,
			lock: fileLock(),
		});

		// @ts-expect-error -- a required field cannot be left undefined
		await expect(prefs().write({ note: "x" })).rejects.toMatchObject({ code: "VALIDATION" });
		// @ts-expect-error -- a required field cannot be set to undefined
		await expect(locked.patch({ mode: undefined })).rejects.toMatchObject({ code: "VALIDATION" });
		expect(await locked.patch({ note: "x" })).toEqual({ mode: "on", note: "x" });
	});

	it("cannot be combined with a default", () => {
		const fields: FieldsDef = {};
		Object.assign(fields, { mode: { type: "string", default: "on", required: true } });
		// @ts-expect-error -- a widened FieldsDef may hold a schema whose output is not JSON data
		expect(() => createStore({ dirPath: tempDir, name: "prefs", fields })).toThrow(
			expect.objectContaining({
				code: "DEFINITION",
				message: `field "mode" mixes "required" with "default" — a default already supplies the value`,
			}),
		);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// store.safeRead
// ────────────────────────────────────────────────────────────────────────────

describe("store.safeRead", () => {
	const FIELDS = {
		mode: { type: "string", choices: ["on", "off"], required: true },
		level: { type: "number", default: 1 },
	} as const satisfies FieldsDef;
	const stores = {
		"without a lock": () => createStore({ dirPath: tempDir, name: "prefs", fields: FIELDS }),
		"with a lock": () =>
			createStore({ dirPath: tempDir, name: "prefs", fields: FIELDS, lock: fileLock() }),
	};

	describe.each(Object.entries(stores))("%s", (_name, prefs) => {
		it("reports no file as missing, and what read() returns as valid", async () => {
			expect(await prefs().safeRead()).toEqual({ status: "missing" });

			// An undeclared key, text in a number field and a missing default are all read() accepts.
			await writeFile(prefsFile(), JSON.stringify({ mode: "off", level: "2", extra: 1 }));
			expect(await prefs().safeRead()).toEqual({
				status: "valid",
				config: await prefs().read(),
			});
			await writeFile(prefsFile(), JSON.stringify({ mode: "on" }));
			expect(await prefs().safeRead()).toEqual({
				status: "valid",
				config: { mode: "on", level: 1 },
			});
		});

		it.each([
			["a file without a required field", "{}", "VALIDATION"],
			["a misspelled key", JSON.stringify({ mod: "on" }), "VALIDATION"],
			["a value outside the choices", JSON.stringify({ mode: "maybe" }), "VALIDATION"],
			["a root that is not an object", "null", "PARSE"],
			["malformed JSON", "{not-json", "PARSE"],
		])("reports %s as invalid, with the error read() throws", async (_case, text, code) => {
			await writeFile(prefsFile(), text);
			const result = await prefs().safeRead();
			expect(result).toMatchObject({ status: "invalid", error: { code } });
			await expect(prefs().read()).rejects.toMatchObject({ code });
		});

		it("reports a path that is not a file as invalid", async () => {
			await mkdir(prefsFile());
			expect(await prefs().safeRead()).toMatchObject({
				status: "invalid",
				error: { code: "PATH" },
			});
		});

		// Creating a symbolic link needs a privilege on Windows.
		it.skipIf(process.platform === "win32")(
			"reports a link to nothing as invalid, not as missing",
			async () => {
				await symlink(join(tempDir, "gone.json"), prefsFile());
				expect(await prefs().safeRead()).toMatchObject({
					status: "invalid",
					error: { code: "PATH" },
				});
			},
		);
	});

	it("reports a file created after it found none as missing, not as invalid", async () => {
		// The open saw no file; by the time the entry is looked up, a writer has created one.
		await writeFile(prefsFile(), JSON.stringify({ mode: "on" }));
		const fs = process.getBuiltinModule("node:fs/promises");
		const open = vi
			.spyOn(fs, "open")
			.mockRejectedValue(Object.assign(new Error("gone"), { code: "ENOENT" }));
		try {
			expect(await stores["without a lock"]().safeRead()).toEqual({ status: "missing" });
		} finally {
			open.mockRestore();
		}
	});

	it("reports a file that cannot be read as invalid", async () => {
		const failure = new Error("the disk failed");
		const fs = process.getBuiltinModule("node:fs/promises");
		const open = vi.spyOn(fs, "open").mockRejectedValue(failure);
		try {
			expect(await stores["without a lock"]().safeRead()).toMatchObject({
				status: "invalid",
				error: { code: "IO", cause: failure },
			});
		} finally {
			open.mockRestore();
		}
	});

	it.skipIf(process.platform === "win32")(
		"reports what a strict lock refuses as invalid",
		async () => {
			const dirPath = join(tempDir, "private");
			const store = createStore({
				dirPath,
				name: "auth",
				fields: BASIC_FIELDS,
				lock: strictLock(),
			});
			await store.write({ theme: "dark", verbose: true });
			expect(await store.safeRead()).toEqual({
				status: "valid",
				config: { theme: "dark", verbose: true },
			});

			await rm(join(dirPath, "auth.json"));
			await symlink(join(tempDir, "elsewhere.json"), join(dirPath, "auth.json"));
			expect(await store.safeRead()).toMatchObject({
				status: "invalid",
				error: { code: "PATH", details: { reason: "symlink" } },
			});
		},
	);
});
