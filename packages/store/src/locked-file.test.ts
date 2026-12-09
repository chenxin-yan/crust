/**
 * @module-tag windows
 * @module-tag macos
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createStore, fileLock, lockedFile, strictLock } from "./index.ts";
import type { LockedFile, StoreFileObject } from "./index.ts";

let tempDir: string;
beforeEach(async () => {
	tempDir = await mkdtemp(join(tmpdir(), "crust-locked-file-"));
});
afterEach(async () => {
	await rm(tempDir, { recursive: true, force: true });
});

const open = () => lockedFile({ dirPath: tempDir, name: "doc", lock: fileLock() });
const text = () => readFile(join(tempDir, "doc.json"), "utf8");
const strict = (dirPath: string) => lockedFile({ dirPath, name: "doc", lock: strictLock() });

describe("lockedFile", () => {
	it("reads no file as undefined, and a file as its whole object", async () => {
		const file = open();
		expect(file.filePath).toBe(join(tempDir, "doc.json"));
		expect(await file.read()).toBeUndefined();
		await writeFile(file.filePath, '{"b":1,"a":{"x":[1]}}');
		expect(await file.read()).toEqual({ b: 1, a: { x: [1] } });
	});

	it("patch sets the keys, keeps the others and their order, and removes a key set to undefined", async () => {
		const file = open();
		await file.patch({ b: 1, a: 2 });
		expect(await text()).toBe('{\n\t"b": 1,\n\t"a": 2\n}\n');
		await file.patch({ a: 3, c: 4 });
		expect(await text()).toBe('{\n\t"b": 1,\n\t"a": 3,\n\t"c": 4\n}\n');
		await file.patch({ b: undefined });
		expect(await text()).toBe('{\n\t"a": 3,\n\t"c": 4\n}\n');
	});

	it("update writes the next document, keeping the order of the keys it keeps and removing the keys it leaves out", async () => {
		const file = open();
		await file.update((current) => {
			expect(current).toBeUndefined();
			return { b: 1, a: 2, c: 3 };
		});
		expect(await text()).toBe('{\n\t"b": 1,\n\t"a": 2,\n\t"c": 3\n}\n');
		await file.update((current) => {
			expect(current).toEqual({ b: 1, a: 2, c: 3 });
			return { d: 4, a: 5, b: 1 };
		});
		expect(await text()).toBe('{\n\t"b": 1,\n\t"a": 5,\n\t"d": 4\n}\n');
	});

	it.each([
		["update returns undefined", (file: LockedFile) => file.update(() => undefined)],
		["patch sets no key", (file: LockedFile) => file.patch({})],
		["patch removes a key the file lacks", (file: LockedFile) => file.patch({ b: undefined })],
	])("writes nothing and creates no file when %s", async (_name, change) => {
		const file = open();
		await change(file);
		expect(await file.read()).toBeUndefined();
		await writeFile(file.filePath, '{ "a": 1 }');
		await change(file);
		expect(await text()).toBe('{ "a": 1 }');
	});

	it("update writes what it returns where there is no file, even an empty document, and nothing when it returns the file's own values", async () => {
		const file = open();
		await file.update(() => ({}));
		expect(await file.read()).toEqual({});
		await writeFile(file.filePath, '{ "a": 1 }');
		await file.update((current) => ({ ...current }));
		expect(await text()).toBe('{ "a": 1 }');
	});

	it("with JSON, writes nothing when patch sets or update returns values equal as JSON to the file's", async () => {
		const file = open();
		const bytes = '{ "tags": ["one"], "o": { "a": [1, { "b": null }] } }';
		await writeFile(file.filePath, bytes);
		await file.patch({ tags: ["one"] });
		await file.patch({ o: { a: [1, { b: null }] } });
		await file.update((current) => ({ ...current, tags: ["one"] }));
		expect(await text()).toBe(bytes);
		await file.patch({ tags: ["one", "two"] });
		expect(JSON.parse(await text())).toEqual({ tags: ["one", "two"], o: { a: [1, { b: null }] } });
	});

	it.each([
		["an array", () => [1, 2]],
		["a promise", async () => ({ a: 1 })],
		["a string", () => "x"],
		["a class instance", () => new Date(0)],
	])("refuses a next document that is %s, leaving the bytes", async (_name, next) => {
		const file = open();
		await writeFile(file.filePath, '{ "a": 1 }');
		// @ts-expect-error -- what a JavaScript caller, or an async callback, may return
		await expect(file.update(next)).rejects.toMatchObject({ code: "VALIDATION" });
		expect(await text()).toBe('{ "a": 1 }');
	});

	it.each([
		["an array", [1, 2]],
		["a string", "x"],
		["a class instance", new Date(0)],
		["a function", () => ({ a: 2 })],
		["undefined", undefined],
	])("refuses keys that are %s, leaving the bytes", async (_name, keys) => {
		const file = open();
		await writeFile(file.filePath, '{ "a": 1 }');
		// @ts-expect-error -- what a JavaScript caller may pass
		await expect(file.patch(keys)).rejects.toMatchObject({ code: "VALIDATION" });
		expect(await text()).toBe('{ "a": 1 }');
	});

	// Node ends a process on an unhandled rejection: the caller's own failure must not be one.
	it("refuses keys or a next document that is a rejecting promise without leaving its rejection unhandled", () => {
		const entry = pathToFileURL(join(import.meta.dirname, "index.ts")).href;
		const script = `import { writeFileSync, readFileSync } from "node:fs";
import { fileLock, lockedFile } from ${JSON.stringify(entry)};
const file = lockedFile({ dirPath: ${JSON.stringify(tempDir)}, name: "doc", lock: fileLock() });
writeFileSync(file.filePath, '{ "a": 1 }');
const codeOf = (pending) => pending.then(() => "none", (error) => error.code);
const updated = await codeOf(file.update(async () => { throw new Error("failed"); }));
const patched = await codeOf(file.patch(Promise.reject(new Error("failed"))));
await new Promise((resolve) => setTimeout(resolve, 50));
console.log(updated, patched, readFileSync(file.filePath, "utf8"));`;
		const result = spawnSync(
			process.execPath,
			["--unhandled-rejections=strict", "--input-type=module", "-e", script],
			{ encoding: "utf8", timeout: 30_000 },
		);
		expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
			status: 0,
			stdout: 'VALIDATION VALIDATION { "a": 1 }\n',
			stderr: "",
		});
	});

	it("writes the values of the keys it checked, reading each key once", async () => {
		let written: unknown;
		const file = lockedFile({
			dirPath: tempDir,
			name: "doc",
			lock: fileLock(),
			format: {
				extension: "conf",
				parse: JSON.parse,
				stringify: (document) => {
					written = document;
					return JSON.stringify(document);
				},
			},
		});
		let reads = 0;
		// NaN on its first read only.
		const keys = () => {
			let read = false;
			return {
				get n() {
					reads += 1;
					const value = read ? 1 : Number.NaN;
					read = true;
					return value;
				},
			};
		};
		await expect(file.patch(keys())).rejects.toMatchObject({ code: "VALIDATION" });
		expect(reads).toBe(1);
		await expect(file.update(keys)).rejects.toMatchObject({ code: "VALIDATION" });
		expect(reads).toBe(2);
		expect(written).toBeUndefined();
	});

	it.each([
		["NaN", Number.NaN],
		["-0 over 0", -0],
		["a nested undefined", { x: undefined }],
	])("refuses to set %s, leaving the bytes", async (_name, value) => {
		const file = open();
		await writeFile(file.filePath, '{ "a": 0 }');
		await expect(file.patch({ a: value })).rejects.toMatchObject({ code: "VALIDATION" });
		await expect(file.update(() => ({ a: value }))).rejects.toMatchObject({
			code: "VALIDATION",
		});
		expect(await text()).toBe('{ "a": 0 }');
	});

	it("refuses a JSON file's own value that JSON would change, such as 1e400, when another key is set", async () => {
		const file = open();
		await writeFile(file.filePath, '{ "big": 1e400 }');
		await expect(file.patch({ a: 1 })).rejects.toMatchObject({ code: "VALIDATION" });
		await expect(file.update((current) => ({ ...current, a: 1 }))).rejects.toMatchObject({
			code: "VALIDATION",
		});
		expect(await text()).toBe('{ "big": 1e400 }');
	});

	it("with a format, keeps a value the format parsed that is not JSON or is undefined, and checks only the keys changed", async () => {
		const when = new Date(0);
		let written: unknown;
		const file = lockedFile({
			dirPath: tempDir,
			name: "doc",
			lock: fileLock(),
			format: {
				extension: "conf",
				parse: () => ({ when, verbose: undefined }),
				stringify: (document) => {
					written = document;
					return "x\n";
				},
			},
		});
		await writeFile(file.filePath, "when = then\n");
		expect((await file.read())?.when).toBe(when);
		await file.patch({ region: "eu", gone: undefined });
		expect(written).toStrictEqual({ when, verbose: undefined, region: "eu" });
		await file.update((current) => ({ ...current, region: "us" }));
		expect(written).toStrictEqual({ when, verbose: undefined, region: "us" });
		await file.update((current = {}) =>
			Object.fromEntries(Object.entries(current).filter(([key]) => key !== "verbose")),
		);
		expect(written).toStrictEqual({ when });
		written = undefined;
		await file.patch({ verbose: undefined });
		expect(written).toStrictEqual({ when });
		await expect(file.patch({ region: Number.NaN })).rejects.toMatchObject({
			code: "VALIDATION",
		});
		await expect(
			file.update((current) => ({ ...current, region: Number.NaN })),
		).rejects.toMatchObject({ code: "VALIDATION" });
	});

	it("update hands a format's stringify a key the next document holds as undefined, and leaves out one it omits", async () => {
		let parsed: StoreFileObject = { k: 1 };
		let written: StoreFileObject = {};
		const file = lockedFile({
			dirPath: tempDir,
			name: "doc",
			lock: fileLock(),
			format: {
				extension: "conf",
				parse: () => parsed,
				stringify: (document) => {
					written = { ...document };
					return "x\n";
				},
			},
		});
		await writeFile(file.filePath, "x\n");
		await file.update(() => ({ k: undefined, n: 2 }));
		expect(Object.hasOwn(written, "k")).toBe(true);
		expect(written).toStrictEqual({ k: undefined, n: 2 });
		await file.update(() => ({ n: 2 }));
		expect(Object.hasOwn(written, "k")).toBe(false);
		parsed = { n: 2 };
		await file.update(() => ({ n: 2, k: undefined }));
		expect(Object.hasOwn(written, "k")).toBe(true);
	});

	it("with a format, reads each value the format parsed once, and checks every key patch sets", async () => {
		let parsed: StoreFileObject = {};
		let writes = 0;
		const file = lockedFile({
			dirPath: tempDir,
			name: "doc",
			lock: fileLock(),
			format: {
				extension: "conf",
				parse: () => parsed,
				stringify: () => {
					writes += 1;
					return "x\n";
				},
			},
		});
		await writeFile(file.filePath, "x\n");
		// A value the format computes on each read, not one JSON keeps.
		parsed = {
			get when() {
				return new Date(0);
			},
		};
		await file.patch({});
		await file.patch({ region: "eu" });
		await file.update((current) => ({ ...current, region: "us" }));
		expect(writes).toBe(2);
		parsed = { n: Number.NaN };
		await file.patch({ region: "eu" });
		await file.update((current) => ({ ...current, region: "us" }));
		expect(writes).toBe(4);
		await expect(file.patch({ n: Number.NaN, region: "eu" })).rejects.toMatchObject({
			code: "VALIDATION",
			details: { issues: [expect.objectContaining({ path: "n" })] },
		});
		expect(writes).toBe(4);
	});

	it("rejects with what the format's stringify throws, and malformed text with PARSE", async () => {
		const refusal = new Error("cannot write that");
		const file = lockedFile({
			dirPath: tempDir,
			name: "doc",
			lock: fileLock(),
			format: {
				extension: "conf",
				parse: JSON.parse,
				stringify: () => {
					throw refusal;
				},
			},
		});
		await expect(file.patch({ a: 1 })).rejects.toBe(refusal);
		await writeFile(file.filePath, "{");
		await expect(file.read()).rejects.toMatchObject({ code: "PARSE" });
	});

	// A store's mutation held in its validator keeps the file's queue, and its lock, taken.
	it.each([false, true])(
		"queues in call order with a store on the same file, and an abort while queued rejects at once (strict: %s)",
		async (isStrict) => {
			const dirPath = join(tempDir, "private");
			const lock = () => (isStrict ? strictLock() : fileLock());
			let release!: () => void;
			let entered!: () => void;
			const inside = new Promise<void>((resolve) => {
				entered = resolve;
			});
			const blocker = createStore({
				dirPath,
				name: "doc",
				lock: lock(),
				fields: {
					n: {
						type: "number",
						validate: () =>
							new Promise<void>((resolve) => {
								release = resolve;
								entered();
							}),
					},
				},
			});
			const store = createStore({
				dirPath,
				name: "doc",
				fields: { n: { type: "number" } },
				lock: lock(),
			});
			const file = lockedFile({ dirPath, name: "doc", lock: lock() });
			const seen: Array<string> = [];
			const holding = blocker.patch({ n: 1 });
			await inside;

			const first = file.update((current) => {
				seen.push(`first saw ${String(current?.n)}`);
				return { ...current, n: 10 };
			});
			const second = store.patch({ n: 2 });
			const third = file.update((current) => {
				seen.push(`third saw ${String(current?.n)}`);
				return undefined;
			});
			const reason = new Error("stop");
			const controller = new AbortController();
			const aborted = file.update(
				() => {
					seen.push("aborted ran");
					return { n: 99 };
				},
				{ signal: controller.signal },
			);
			await expect(file.patch({ n: 98 }, { signal: AbortSignal.abort(reason) })).rejects.toBe(
				reason,
			);
			controller.abort(reason);
			await expect(aborted).rejects.toBe(reason);
			await expect(file.remove({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
			expect(seen).toEqual([]);

			release();
			await Promise.all([holding, first, second, third]);
			expect(seen).toEqual(["first saw 1", "third saw 2"]);
			expect(await file.read()).toEqual({ n: 2 });
		},
	);

	it("remove deletes the file, and with no directory is done without creating one", async () => {
		const file = open();
		await file.patch({ a: 1 });
		await file.remove();
		expect(existsSync(file.filePath)).toBe(false);
		const missing = lockedFile({ dirPath: join(tempDir, "none"), name: "doc", lock: fileLock() });
		await missing.remove();
		expect(existsSync(join(tempDir, "none"))).toBe(false);
	});

	it.each([
		["a relative dirPath", { dirPath: "state", name: "doc" }, "state"],
		["a name with a separator", { name: "../doc" }, "../doc"],
		["an empty name", { name: " " }, " "],
		[
			"an extension of a lock file",
			{
				name: "doc",
				format: { extension: "json.lock", parse: JSON.parse, stringify: JSON.stringify },
			},
			"doc.json.lock",
		],
	])("refuses %s with PATH", (_name, options, path) => {
		expect(() => lockedFile({ dirPath: tempDir, ...options, lock: fileLock() })).toThrow(
			expect.objectContaining({ code: "PATH", details: { path } }),
		);
	});

	it("refuses a lock that is not one with DEFINITION", () => {
		// @ts-expect-error -- a caller past the types
		expect(() => lockedFile({ dirPath: tempDir, name: "doc", lock: {} })).toThrow(
			expect.objectContaining({ code: "DEFINITION" }),
		);
		// @ts-expect-error -- a lock is required
		expect(() => lockedFile({ dirPath: tempDir, name: "doc" })).toThrow(
			expect.objectContaining({ code: "DEFINITION" }),
		);
	});

	describe.skipIf(process.platform === "win32")("with a strict lock", () => {
		it("writes a 0600 file, in a 0700 directory it creates and in an existing 0755 one as it is", async () => {
			const created = strict(join(tempDir, "new"));
			await created.patch({ a: 1 });
			expect((await stat(created.filePath)).mode & 0o777).toBe(0o600);
			expect((await stat(join(tempDir, "new"))).mode & 0o777).toBe(0o700);
			await mkdir(join(tempDir, "old"));
			// Not through mkdir's mode, which the umask narrows.
			await chmod(join(tempDir, "old"), 0o755);
			const existing = strict(join(tempDir, "old"));
			await existing.patch({ a: 1 });
			expect((await stat(existing.filePath)).mode & 0o777).toBe(0o600);
			expect((await stat(join(tempDir, "old"))).mode & 0o777).toBe(0o755);
		});

		it("refuses a file that is a link, also a link to nothing, on read, patch, update and remove", async () => {
			const dir = join(tempDir, "s");
			await mkdir(dir, { mode: 0o700 });
			const file = strict(dir);
			await symlink(join(dir, "nothing"), file.filePath);
			const refused = { code: "PATH", details: { reason: "symlink" } };
			await expect(file.read()).rejects.toMatchObject(refused);
			await expect(file.patch({ a: 1 })).rejects.toMatchObject(refused);
			await expect(file.update(() => ({ a: 1 }))).rejects.toMatchObject(refused);
			await expect(file.remove()).rejects.toMatchObject(refused);
		});

		it("refuses a file others can read on read, patch and update, and still removes it", async () => {
			const dir = join(tempDir, "s");
			await mkdir(dir, { mode: 0o700 });
			const file = strict(dir);
			await writeFile(file.filePath, '{ "a": 1 }');
			await chmod(file.filePath, 0o644);
			const refused = { code: "PATH", details: { reason: "file" } };
			await expect(file.read()).rejects.toMatchObject(refused);
			await expect(file.patch({ a: 2 })).rejects.toMatchObject(refused);
			await expect(file.update(() => ({ a: 2 }))).rejects.toMatchObject(refused);
			await file.remove();
			expect(existsSync(file.filePath)).toBe(false);
		});
	});
});
