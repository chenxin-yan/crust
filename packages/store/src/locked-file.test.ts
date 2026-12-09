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

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { createStore, fileLock, lockedFile, strictLock } from "./index.ts";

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

	it("patch sets the returned keys, keeps the others and their order, and removes a key set to undefined", async () => {
		const file = open();
		await file.patch((current) => {
			expect(current).toBeUndefined();
			return { b: 1, a: 2 };
		});
		expect(await text()).toBe('{\n\t"b": 1,\n\t"a": 2\n}\n');
		await file.patch(() => ({ a: 3, c: 4 }));
		expect(await text()).toBe('{\n\t"b": 1,\n\t"a": 3,\n\t"c": 4\n}\n');
		await file.patch(() => ({ b: undefined }));
		expect(await text()).toBe('{\n\t"a": 3,\n\t"c": 4\n}\n');
	});

	it("a change of undefined writes nothing and creates no file", async () => {
		const file = open();
		await file.patch(() => undefined);
		expect(existsSync(file.filePath)).toBe(false);
		await writeFile(file.filePath, '{ "a": 1 }');
		await file.patch(() => undefined);
		expect(await text()).toBe('{ "a": 1 }');
	});

	it.each([
		["an array", () => [1, 2]],
		["a promise", async () => ({ a: 1 })],
		["a string", () => "x"],
		["a class instance", () => new Date(0)],
	])("refuses a change that is %s, leaving the bytes", async (_name, change) => {
		const file = open();
		await writeFile(file.filePath, '{ "a": 1 }');
		// @ts-expect-error -- what a JavaScript caller, or an async callback, may return
		await expect(file.patch(change)).rejects.toMatchObject({ code: "VALIDATION" });
		expect(await text()).toBe('{ "a": 1 }');
	});

	// Node ends a process on an unhandled rejection: the callback's own failure must not be one.
	it("refuses a change that is a rejecting promise without leaving its rejection unhandled", () => {
		const entry = pathToFileURL(join(import.meta.dirname, "index.ts")).href;
		const script = `import { writeFileSync, readFileSync } from "node:fs";
import { fileLock, lockedFile } from ${JSON.stringify(entry)};
const file = lockedFile({ dirPath: ${JSON.stringify(tempDir)}, name: "doc", lock: fileLock() });
writeFileSync(file.filePath, '{ "a": 1 }');
const code = await file.patch(async () => { throw new Error("failed"); }).then(() => "none", (error) => error.code);
await new Promise((resolve) => setTimeout(resolve, 50));
console.log(code, readFileSync(file.filePath, "utf8"));`;
		const result = spawnSync(
			process.execPath,
			["--unhandled-rejections=strict", "--input-type=module", "-e", script],
			{ encoding: "utf8", timeout: 30_000 },
		);
		expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
			status: 0,
			stdout: 'VALIDATION { "a": 1 }\n',
			stderr: "",
		});
	});

	it("writes the values of the keys it checked, reading each of the change's keys once", async () => {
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
		const change = {
			get n() {
				reads += 1;
				return reads === 1 ? Number.NaN : 1;
			},
		};
		await expect(file.patch(() => change)).rejects.toMatchObject({ code: "VALIDATION" });
		expect(written).toBeUndefined();
		expect(reads).toBe(1);
	});

	it.each([
		["NaN", Number.NaN],
		["-0 over 0", -0],
		["a nested undefined", { x: undefined }],
	])("refuses to set %s, leaving the bytes", async (_name, value) => {
		const file = open();
		await writeFile(file.filePath, '{ "a": 0 }');
		await expect(file.patch(() => ({ a: value }))).rejects.toMatchObject({ code: "VALIDATION" });
		expect(await text()).toBe('{ "a": 0 }');
	});

	it("refuses a JSON file's own value that JSON would change, such as 1e400, when another key is set", async () => {
		const file = open();
		await writeFile(file.filePath, '{ "big": 1e400 }');
		await expect(file.patch(() => ({ a: 1 }))).rejects.toMatchObject({ code: "VALIDATION" });
		expect(await text()).toBe('{ "big": 1e400 }');
	});

	it("with a format, keeps a value the format parsed that is not JSON or is undefined, and checks only the keys set", async () => {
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
		await file.patch(() => ({ region: "eu", gone: undefined }));
		expect(written).toStrictEqual({ when, verbose: undefined, region: "eu" });
		await expect(file.patch(() => ({ region: Number.NaN }))).rejects.toMatchObject({
			code: "VALIDATION",
		});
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
		await expect(file.patch(() => ({ a: 1 }))).rejects.toBe(refusal);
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

			const first = file.patch((current) => {
				seen.push(`first saw ${String(current?.n)}`);
				return { n: 10 };
			});
			const second = store.patch({ n: 2 });
			const third = file.patch((current) => {
				seen.push(`third saw ${String(current?.n)}`);
				return undefined;
			});
			const reason = new Error("stop");
			const controller = new AbortController();
			const aborted = file.patch(
				() => {
					seen.push("aborted ran");
					return { n: 99 };
				},
				{ signal: controller.signal },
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
		await file.patch(() => ({ a: 1 }));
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
		// A file restored with another user's owner: a privileged write must not give its own data to them.
		it("never gives the replacement the replaced file's owner", async () => {
			const file = strict(tempDir);
			await file.patch(() => ({ a: 1 }));
			const uid = process.getuid?.() ?? 0;
			const fs = process.getBuiltinModule("node:fs/promises");
			const actualStat = fs.stat;
			const statSpy = vi
				.spyOn(fs, "stat")
				.mockImplementation(async (path) =>
					String(path) === file.filePath
						? Object.assign(await actualStat(path), { uid: uid + 1 })
						: actualStat(path),
				);
			// Succeeds as it would for root, so a copied owner would stick.
			const chownSpy = vi.spyOn(fs, "chown").mockResolvedValue(undefined);
			try {
				await file.patch(() => ({ a: 2 }));
				expect(chownSpy).not.toHaveBeenCalled();
			} finally {
				statSpy.mockRestore();
				chownSpy.mockRestore();
			}
			expect(await file.read()).toEqual({ a: 2 });
		});

		it("writes a 0600 file, in a 0700 directory it creates and in an existing 0755 one as it is", async () => {
			const created = strict(join(tempDir, "new"));
			await created.patch(() => ({ a: 1 }));
			expect((await stat(created.filePath)).mode & 0o777).toBe(0o600);
			expect((await stat(join(tempDir, "new"))).mode & 0o777).toBe(0o700);
			await mkdir(join(tempDir, "old"));
			// Not through mkdir's mode, which the umask narrows.
			await chmod(join(tempDir, "old"), 0o755);
			const existing = strict(join(tempDir, "old"));
			await existing.patch(() => ({ a: 1 }));
			expect((await stat(existing.filePath)).mode & 0o777).toBe(0o600);
			expect((await stat(join(tempDir, "old"))).mode & 0o777).toBe(0o755);
		});

		it("refuses a file that is a link, also a link to nothing, on read, patch and remove", async () => {
			const dir = join(tempDir, "s");
			await mkdir(dir, { mode: 0o700 });
			const file = strict(dir);
			await symlink(join(dir, "nothing"), file.filePath);
			const refused = { code: "PATH", details: { reason: "symlink" } };
			await expect(file.read()).rejects.toMatchObject(refused);
			await expect(file.patch(() => ({ a: 1 }))).rejects.toMatchObject(refused);
			await expect(file.remove()).rejects.toMatchObject(refused);
		});

		it("refuses a file others can read on read and patch, and still removes it", async () => {
			const dir = join(tempDir, "s");
			await mkdir(dir, { mode: 0o700 });
			const file = strict(dir);
			await writeFile(file.filePath, '{ "a": 1 }');
			await chmod(file.filePath, 0o644);
			const refused = { code: "PATH", details: { reason: "file" } };
			await expect(file.read()).rejects.toMatchObject(refused);
			await expect(file.patch(() => ({ a: 2 }))).rejects.toMatchObject(refused);
			await file.remove();
			expect(existsSync(file.filePath)).toBe(false);
		});
	});
});
