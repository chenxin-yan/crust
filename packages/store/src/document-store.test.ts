import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createDocumentStore, createStore } from "./index.ts";

describe("readDocument() and createDocumentStore()", () => {
	let tempDir: string;

	beforeEach(() => {
		tempDir = mkdtempSync(join(tmpdir(), "crust-doc-store-"));
	});

	afterEach(() => {
		rmSync(tempDir, { recursive: true, force: true });
	});

	const createStores = () => ({
		documentStore: createDocumentStore({
			dirPath: tempDir,
			name: "telemetry",
			access: "private",
			fields: {
				telemetry: { type: "string", choices: ["on", "off"] },
			},
		}),
		fullStore: createStore({
			dirPath: tempDir,
			name: "telemetry-full",
			fields: {
				telemetry: { type: "string", choices: ["on", "off"] },
			},
		}),
	});

	it.each(["documentStore", "fullStore"] as const)(
		"%s: distinguishes missing, valid, and invalid documents ({}, unknown key, extra key, null, bad JSON)",
		async (kind) => {
			const store = createStores()[kind];
			const filePath =
				kind === "documentStore"
					? join(tempDir, "telemetry.json")
					: join(tempDir, "telemetry-full.json");

			expect(await store.readDocument()).toEqual({ status: "missing" });

			await store.write({ telemetry: "on" });
			expect(await store.readDocument()).toEqual({
				status: "valid",
				config: { telemetry: "on" },
			});

			// {}
			writeFileSync(filePath, "{}");
			expect(await store.readDocument()).toMatchObject({
				status: "invalid",
				error: { code: "VALIDATION" },
				reason: expect.stringContaining("telemetry"),
			});

			// unknown key
			writeFileSync(filePath, JSON.stringify({ wrong: "on" }));
			expect(await store.readDocument()).toMatchObject({
				status: "invalid",
				error: { code: "VALIDATION" },
				reason: expect.stringContaining("wrong"),
			});

			// extra key
			writeFileSync(filePath, JSON.stringify({ telemetry: "on", extra: 1 }));
			expect(await store.readDocument()).toMatchObject({
				status: "invalid",
				error: { code: "VALIDATION" },
				reason: expect.stringContaining("extra"),
			});

			// null
			writeFileSync(filePath, "null");
			expect(await store.readDocument()).toMatchObject({
				status: "invalid",
				error: { code: "PARSE" },
			});

			// bad JSON
			writeFileSync(filePath, "{not-json");
			expect(await store.readDocument()).toMatchObject({
				status: "invalid",
				error: { code: "PARSE" },
			});
		},
	);

	it.skipIf(process.platform === "win32").each(["documentStore", "fullStore"] as const)(
		"%s: reports a dangling symlink as invalid",
		async (kind) => {
			const store = createStores()[kind];
			const filePath =
				kind === "documentStore"
					? join(tempDir, "telemetry.json")
					: join(tempDir, "telemetry-full.json");
			symlinkSync(join(tempDir, "missing-target.json"), filePath);
			expect(await store.readDocument()).toMatchObject({
				status: "invalid",
				error: { code: "PATH" },
			});
		},
	);

	it.skipIf(process.platform === "win32")(
		"createDocumentStore writes private files atomically and supports read/reset",
		async () => {
			const nestedDir = join(tempDir, "nested");
			const store = createDocumentStore({
				dirPath: nestedDir,
				name: "prefs",
				access: "private",
				fields: {
					enabled: { type: "boolean", default: false },
				},
			});

			expect(await store.read()).toEqual({ enabled: false });
			await store.write({ enabled: true });
			expect(JSON.parse(readFileSync(store.path, "utf8"))).toEqual({ enabled: true });
			expect(statSync(nestedDir).mode & 0o777).toBe(0o700);
			expect(statSync(store.path).mode & 0o777).toBe(0o600);

			chmodSync(store.path, 0o600);
			await store.reset();
			expect(await store.readDocument()).toEqual({ status: "missing" });
		},
	);

	it("createDocumentStore strips UTF-8 BOM on readDocument", async () => {
		const store = createStores().documentStore;
		writeFileSync(store.path, `\uFEFF${JSON.stringify({ telemetry: "on" })}`);
		expect(await store.readDocument()).toEqual({
			status: "valid",
			config: { telemetry: "on" },
		});
	});

	it("createDocumentStore.write rejects missing/undefined fields, extra keys, unstable transforms, and sparse arrays", async () => {
		const store = createStores().documentStore;
		await store.write({ telemetry: "on" });

		await expect(store.write({ telemetry: undefined })).rejects.toMatchObject({
			code: "VALIDATION",
		});
		// @ts-expect-error -- Runtime check for callers passing an extra key past TypeScript.
		await expect(store.write({ telemetry: "off", extra: 1 })).rejects.toMatchObject({
			code: "VALIDATION",
		});
		expect(await store.readDocument()).toEqual({
			status: "valid",
			config: { telemetry: "on" },
		});

		const trimStore = createDocumentStore({
			dirPath: tempDir,
			name: "trim",
			fields: {
				label: {
					type: "string",
					validate(value) {
						const trimmed = value.trim();
						if (trimmed.length === 0) {
							throw new Error("label must not be empty");
						}
						return { value: trimmed };
					},
				},
			},
		});
		await expect(trimStore.write({ label: "   " })).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(trimStore.write({ label: "  ok  " })).resolves.toEqual({ label: "ok" });

		const doubleStore = createDocumentStore({
			dirPath: tempDir,
			name: "double",
			fields: {
				count: {
					type: "number",
					validate(value) {
						if (value > 100) {
							throw new Error("count must be <= 100");
						}
						return { value: value * 2 };
					},
				},
			},
		});
		await expect(doubleStore.write({ count: 60 })).rejects.toMatchObject({
			code: "VALIDATION",
		});

		const arrayStore = createDocumentStore({
			dirPath: tempDir,
			name: "sparse",
			fields: {
				nums: { type: "number", array: true },
			},
		});
		const sparse: Array<number> = [];
		sparse.length = 2;
		await expect(arrayStore.write({ nums: sparse })).rejects.toMatchObject({
			code: "VALIDATION",
		});
	});
});
