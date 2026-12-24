/**
 * @module-tag windows
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, parse, resolve, sep, win32 } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
	expandHome,
	isSameEntry,
	isWithin,
	removalReaches,
	resolvePathLike,
	resolveUserPath,
	resolvesThrough,
	walkPath,
} from "../src/path.ts";

describe("isWithin", () => {
	it("distinguishes descendants from sibling paths with the same prefix", () => {
		const parent = join("tmp", "skills");
		expect(isWithin(parent, parent)).toBe(true);
		expect(isWithin(parent, join(parent, "authored"))).toBe(true);
		expect(isWithin(parent, join("tmp", "skills-backup"))).toBe(false);
	});
});

describe("expandHome", () => {
	it("replaces only a leading ~ and leaves the rest for the filesystem", () => {
		expect(expandHome("~/a/../b")).toBe(`${homedir()}/a/../b`);
		expect(expandHome("a/../b")).toBe("a/../b");
	});
});

describe("resolveUserPath", () => {
	it("resolves a relative path against the working directory", () => {
		expect(resolveUserPath(join("a", "b"))).toBe(join(process.cwd(), "a", "b"));
	});

	it("expands a leading ~ before a forward slash or the platform separator", () => {
		expect(resolveUserPath("~")).toBe(homedir());
		expect(resolveUserPath("~/a")).toBe(join(homedir(), "a"));
		expect(resolveUserPath(String.raw`~\a`)).toBe(
			process.platform === "win32" ? join(homedir(), "a") : join(process.cwd(), String.raw`~\a`),
		);
	});

	it("keeps ~user and an inner ~ literal", () => {
		expect(resolveUserPath("~user/a")).toBe(join(process.cwd(), "~user", "a"));
		expect(resolveUserPath("a/~")).toBe(join(process.cwd(), "a", "~"));
	});

	it("rejects an empty path", () => {
		expect(() => resolveUserPath("")).toThrow("Path cannot be empty");
	});
});

describe("resolvePathLike", () => {
	it("resolves a relative string against the working directory and keeps ~ literal", () => {
		expect(resolvePathLike(join("a", "b"))).toBe(join(process.cwd(), "a", "b"));
		expect(resolvePathLike("~/a")).toBe(join(process.cwd(), "~", "a"));
	});

	it("converts a file: URL object and leaves a file: string literal", () => {
		const dir = resolve("a");
		expect(resolvePathLike(pathToFileURL(dir))).toBe(dir);
		expect(resolvePathLike("file:a")).toBe(join(process.cwd(), "file:a"));
	});

	it("rejects a URL that is not file: and an empty string", () => {
		expect(() => resolvePathLike(new URL("https://example.com/a"))).toThrow(
			'Path URL must use the file: protocol, got "https:".',
		);
		expect(() => resolvePathLike("")).toThrow("Path cannot be empty");
	});
});

// What a filesystem without file IDs reports: zero for every entry.
function withoutFileIds(): void {
	const fs = process.getBuiltinModule("node:fs");
	const { lstatSync } = fs;
	vi.spyOn(fs, "lstatSync").mockImplementation((path, options) => {
		const stats = lstatSync(path, options);
		return stats && Object.assign(stats, { ino: 0n });
	});
}

describe("resolvesThrough and removalReaches", () => {
	let tempRoot: string;

	beforeEach(() => {
		tempRoot = mkdtempSync(join(tmpdir(), "crust-path-walk-"));
	});

	afterEach(() => {
		vi.restoreAllMocks();
		rmSync(tempRoot, { recursive: true, force: true });
	});

	it("finds a path inside a directory on a filesystem without file IDs", () => {
		mkdirSync(join(tempRoot, ".crust", "source"), { recursive: true });
		withoutFileIds();

		expect(resolvesThrough(join(tempRoot, ".crust", "source"), join(tempRoot, ".crust"))).toBe(
			true,
		);
		expect(removalReaches(join(tempRoot, ".crust"), join(tempRoot, ".crust", "source"))).toBe(true);
	});

	it("tells unrelated directories apart on a filesystem without file IDs", () => {
		mkdirSync(join(tempRoot, "skills"));
		mkdirSync(join(tempRoot, "authored"));
		withoutFileIds();

		expect(resolvesThrough(join(tempRoot, "authored"), join(tempRoot, "skills"))).toBe(false);
		expect(removalReaches(join(tempRoot, "skills"), join(tempRoot, "authored"))).toBe(false);
	});

	it("counts two spellings the filesystem resolves to one directory as one entry when there are no file IDs", () => {
		const canonical = join(tempRoot, "canonical");
		// Another spelling of `canonical`, as a short name, `\\?\` or another normalization is.
		const alias = join(tempRoot, "alias");
		mkdirSync(join(canonical, "skills", "authored"), { recursive: true });
		mkdirSync(join(alias, "skills"), { recursive: true });
		withoutFileIds();
		const { realpathSync } = process.getBuiltinModule("node:fs");
		const { native } = realpathSync;
		vi.spyOn(realpathSync, "native").mockImplementation((path, options) =>
			native(String(path).replace(alias, canonical), options),
		);

		expect(removalReaches(join(alias, "skills"), join(canonical, "skills", "authored"))).toBe(true);
		expect(resolvesThrough(join(canonical, "skills", "authored"), join(alias, "skills"))).toBe(
			true,
		);
	});

	it("counts spellings that differ only in letter case or normalization as one entry when there are no file IDs", () => {
		const entry = { dev: 1n, ino: 0n, path: join(tempRoot, ".crust") };
		expect(isSameEntry(entry, { ...entry, path: join(tempRoot, ".CRUST") })).toBe(true);
		expect(
			isSameEntry(
				{ ...entry, path: join(tempRoot, "Caf\u00e9") },
				{ ...entry, path: join(tempRoot, "Cafe\u0301") },
			),
		).toBe(true);
		expect(isSameEntry(entry, { ...entry, path: join(tempRoot, ".crust2") })).toBe(false);
		expect(isSameEntry(entry, { ...entry, dev: 2n })).toBe(false);
		expect(isSameEntry({ ...entry, ino: 7n }, { ...entry, path: "elsewhere", ino: 7n })).toBe(true);
	});

	it("stops at a missing entry", () => {
		mkdirSync(join(tempRoot, "kept"));

		expect(resolvesThrough(join(tempRoot, "kept", "missing", "x"), join(tempRoot, "kept"))).toBe(
			true,
		);
		expect(resolvesThrough(join(tempRoot, "kept"), join(tempRoot, "missing"))).toBe(false);
		expect(removalReaches(join(tempRoot, "missing"), join(tempRoot, "kept"))).toBe(false);
	});

	it("visits the root", () => {
		const { root } = parse(tempRoot);

		expect(resolvesThrough(tempRoot, root)).toBe(true);
		expect(resolvesThrough(root, root)).toBe(true);
		expect(removalReaches(tempRoot, root)).toBe(true);
	});

	it("refuses a path whose root it cannot take apart, such as an extended UNC path", () => {
		// A share as Windows is assumed to answer for it: `\\?\UNC\server\share` is another spelling
		// of `\\server\share`, and `\\?\UNC` alone names nothing. The path rules are Node's own.
		const share = [
			String.raw`\\server\share`,
			String.raw`\\server\share\skills`,
			String.raw`\\server\share\skills\authored`,
		];
		const lstatSync = (path: string) => {
			const index = share.indexOf(
				path.replace(/^\\\\\?\\UNC\\/i, String.raw`\\`).replace(/\\$/, ""),
			);
			return index === -1
				? undefined
				: { dev: 1n, ino: BigInt(index + 1), isDirectory: () => true, isSymbolicLink: () => false };
		};
		const getBuiltinModule = process.getBuiltinModule.bind(process);
		vi.spyOn(process, "getBuiltinModule").mockImplementation((id: string) =>
			id === "node:path"
				? win32
				: id === "node:fs"
					? { lstatSync, statSync: lstatSync }
					: getBuiltinModule(id),
		);
		const { platform } = process;
		Object.defineProperty(process, "platform", { value: "win32" });
		try {
			expect(
				removalReaches(
					String.raw`\\server\share\skills`,
					String.raw`\\server\share\skills\authored`,
				),
			).toBe(true);
			expect(() =>
				removalReaches(
					String.raw`\\?\UNC\server\share\skills`,
					String.raw`\\server\share\skills\authored`,
				),
			).toThrow("Cannot tell");
			expect(() =>
				removalReaches(
					String.raw`\\server\share\skills`,
					String.raw`\\?\UNC\server\share\skills\authored`,
				),
			).toThrow("Cannot tell");
		} finally {
			Object.defineProperty(process, "platform", { value: platform });
		}
	});

	it("reaches the directory a path ending in .. names", () => {
		mkdirSync(join(tempRoot, "a", "b"), { recursive: true });
		mkdirSync(join(tempRoot, "a", "c"));

		// `join` would drop the `..` before the walk saw it.
		expect(removalReaches(join(tempRoot, "a", "b"), `${join(tempRoot, "a", "c")}${sep}..`)).toBe(
			true,
		);
	});

	describe.skipIf(process.platform === "win32")("through symlinks", () => {
		it("follows a relative link whose target climbs out of a linked directory", () => {
			mkdirSync(join(tempRoot, "real", "inner"), { recursive: true });
			mkdirSync(join(tempRoot, "kept"));
			symlinkSync(join(tempRoot, "real", "inner"), join(tempRoot, "inner-link"));
			// `..` applies to the real directory the link sits in, not to the spelling that reached it.
			symlinkSync(join("..", "..", "kept"), join(tempRoot, "real", "inner", "up"));

			expect(resolvesThrough(join(tempRoot, "inner-link", "up"), join(tempRoot, "kept"))).toBe(
				true,
			);
			expect(resolvesThrough(join(tempRoot, "inner-link", "up"), join(tempRoot, "real"))).toBe(
				true,
			);
			expect(
				removalReaches(join(tempRoot, "kept", "fresh"), join(tempRoot, "inner-link", "up")),
			).toBe(true);
			expect(resolvesThrough(join(tempRoot, "kept"), join(tempRoot, "real"))).toBe(false);
		});

		it("counts a link the entry holds even when its target lies elsewhere", () => {
			mkdirSync(join(tempRoot, "src"));
			mkdirSync(join(tempRoot, ".crust"));
			symlinkSync(join("..", "src"), join(tempRoot, ".crust", "relay"));
			symlinkSync(join(".crust", "relay"), join(tempRoot, "relayed"));

			expect(resolvesThrough(join(tempRoot, "relayed"), join(tempRoot, ".crust"))).toBe(true);
			// Removing a final link unlinks it and leaves its target alone.
			expect(removalReaches(join(tempRoot, "relayed"), join(tempRoot, "src"))).toBe(false);
		});

		it("refuses to go through a file as through a directory, as the filesystem does", () => {
			writeFileSync(join(tempRoot, "file"), "");
			symlinkSync(`file${sep}..`, join(tempRoot, "up"));

			for (const path of [`file${sep}..`, `file${sep}.`, `file${sep}`, "up"]) {
				expect(() => walkPath(`${tempRoot}${sep}${path}`, true)).toThrow("ENOTDIR");
			}
		});

		it("stops at a link removed before it is read, and reports any other error", () => {
			mkdirSync(join(tempRoot, "kept"));
			symlinkSync("kept", join(tempRoot, "link"));
			const fs = process.getBuiltinModule("node:fs");
			// Another process removes the link between the walk's lstat and its readlink.
			const readlink = vi.spyOn(fs, "readlinkSync").mockImplementation(() => {
				rmSync(join(tempRoot, "link"));
				throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
			});

			const { visited, reached } = walkPath(join(tempRoot, "link"), true);
			expect(reached).toBeUndefined();
			expect(visited.at(-1)?.path).toBe(join(tempRoot, "link"));

			symlinkSync("kept", join(tempRoot, "link"));
			readlink.mockImplementation(() => {
				throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
			});
			expect(() => walkPath(join(tempRoot, "link"), true)).toThrow("EACCES");
		});

		it("gives up on a link cycle instead of recursing forever", () => {
			symlinkSync(join(tempRoot, "b"), join(tempRoot, "a"));
			symlinkSync(join(tempRoot, "a"), join(tempRoot, "b"));

			expect(() => resolvesThrough(join(tempRoot, "a"), tempRoot)).toThrow(
				"Too many symbolic links",
			);
		});

		it("keeps a backslash in a POSIX file name, where it is not a separator", () => {
			const dir = join(tempRoot, String.raw`work\copy`);
			mkdirSync(join(dir, "skills"), { recursive: true });

			expect(resolvesThrough(join(dir, "skills"), dir)).toBe(true);
			expect(removalReaches(dir, join(dir, "skills"))).toBe(true);
		});
	});
});
