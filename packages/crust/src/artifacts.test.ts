import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import type { PathLike, StatSyncOptions } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { collectIncludeDirs, mergeEntryArtifacts } from "./artifacts.ts";
import type { ArtifactOwner } from "./artifacts.ts";

// Counts the lstat and realpath calls a crust.include check makes, and fakes lstat's results.
vi.mock("node:fs", async (importOriginal) => {
	const fs = await importOriginal<typeof import("node:fs")>();
	return {
		...fs,
		lstatSync: vi.fn(fs.lstatSync),
		realpathSync: Object.assign(vi.fn(fs.realpathSync), { native: fs.realpathSync.native }),
	};
});

describe("collectIncludeDirs", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-include-dirs-"));
	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));
	// `@crustjs/utils/path` reads the built-in through `process.getBuiltinModule`, which `vi.mock` does not reach.
	const realLstatSync = process.getBuiltinModule("node:fs").lstatSync;
	const builtinLstat = vi.spyOn(process.getBuiltinModule("node:fs"), "lstatSync");
	// What a filesystem without file IDs reports: zero for every entry.
	const zeroIds = (path: PathLike, options?: StatSyncOptions) => {
		const stats = realLstatSync(path, options);
		return stats && Object.assign(stats, { ino: 0n });
	};

	it("checks each entry of a crust.include directory once, not each component of its path", () => {
		const stageDir = join(tmpDir, ".crust.lock", "stage");
		mkdirSync(stageDir, { recursive: true });
		mkdirSync(join(tmpDir, ".crust"));
		let entries = 1;
		for (let dir = 0; dir < 10; dir++) {
			mkdirSync(join(tmpDir, "assets", `${dir}`), { recursive: true });
			entries++;
			for (let file = 0; file < 10; file++) {
				writeFileSync(join(tmpDir, "assets", `${dir}`, `${file}.txt`), "x\n");
				entries++;
			}
		}
		vi.mocked(lstatSync).mockClear();
		builtinLstat.mockClear();
		vi.mocked(realpathSync).mockClear();

		expect(collectIncludeDirs(tmpDir, [stageDir, join(tmpDir, ".crust")], ["assets"], [])).toEqual([
			"assets",
		]);
		// Resolving every entry's path from / against each output directory made a large include slow.
		expect(vi.mocked(lstatSync).mock.calls.length + builtinLstat.mock.calls.length).toBeLessThan(
			entries * 2,
		);
		// Each realpath walks the whole path again; an entry below a resolved directory extends its path.
		expect(vi.mocked(realpathSync).mock.calls.length).toBeLessThan(entries);
	});

	it("rejects a link to the project, which holds .crust, on a filesystem without file IDs", () => {
		const project = mkdtempSync(join(tmpDir, "zero-ids-"));
		const stageDir = join(project, ".crust.lock", "stage");
		mkdirSync(stageDir, { recursive: true });
		mkdirSync(join(project, ".crust"));
		mkdirSync(join(project, "assets"));
		symlinkSync("..", join(project, "assets", "project"), "dir");
		vi.mocked(lstatSync).mockImplementation(zeroIds);
		builtinLstat.mockImplementation(zeroIds);
		try {
			expect(() =>
				collectIncludeDirs(project, [stageDir, join(project, ".crust")], ["assets"], []),
			).toThrow('package.json crust.include entry "assets" overlaps the build output directory');
		} finally {
			vi.mocked(lstatSync).mockReset();
			builtinLstat.mockReset();
		}
	});
});

describe("mergeEntryArtifacts", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-merge-artifacts-"));
	const artifactDir = join(tmpDir, "artifacts");
	const write = (path: string, content = "x\n") => {
		mkdirSync(join(tmpDir, path, ".."), { recursive: true });
		writeFileSync(join(tmpDir, path), content);
	};

	beforeEach(() => rmSync(tmpDir, { recursive: true, force: true }));
	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	it("merges distinct paths from every entry", () => {
		write("greet/man/greet.1", "greet man\n");
		write("greet/skills/greet/SKILL.md", "greet skill\n");
		write("admin/man/admin.1", "admin man\n");
		write("admin/skills/admin/SKILL.md", "admin skill\n");
		const owners = new Map<string, ArtifactOwner>();

		mergeEntryArtifacts(join(tmpDir, "greet"), artifactDir, "greet", owners);
		mergeEntryArtifacts(join(tmpDir, "admin"), artifactDir, "admin", owners);

		expect(readFileSync(join(artifactDir, "man", "greet.1"), "utf8")).toBe("greet man\n");
		expect(readFileSync(join(artifactDir, "man", "admin.1"), "utf8")).toBe("admin man\n");
		expect(readFileSync(join(artifactDir, "skills", "greet", "SKILL.md"), "utf8")).toBe(
			"greet skill\n",
		);
		expect(readFileSync(join(artifactDir, "skills", "admin", "SKILL.md"), "utf8")).toBe(
			"admin skill\n",
		);
	});

	it("rejects a file two entries both write, naming both commands", () => {
		write("greet/completions/_shared");
		write("greet/man/greet.1");
		write("admin/man/greet.1", "overwrite attempt\n");
		const owners = new Map<string, ArtifactOwner>();
		mergeEntryArtifacts(join(tmpDir, "greet"), artifactDir, "greet", owners);

		expect(() => mergeEntryArtifacts(join(tmpDir, "admin"), artifactDir, "admin", owners)).toThrow(
			'Build artifact "man/greet.1" is written by both bin "greet" and "admin".',
		);
		expect(readFileSync(join(artifactDir, "man", "greet.1"), "utf8")).toBe("x\n");
	});

	it("merges a file several entries write with the same bytes, as one API's data shared by bins", () => {
		for (const bin of ["greet", "admin", "third"]) {
			write(`${bin}/openapi/index.json`, "{}\n");
		}
		const owners = new Map<string, ArtifactOwner>();

		for (const bin of ["greet", "admin", "third"]) {
			mergeEntryArtifacts(join(tmpDir, bin), artifactDir, bin, owners);
		}

		expect(readFileSync(join(artifactDir, "openapi", "index.json"), "utf8")).toBe("{}\n");
	});

	it("rejects a directory in one entry that is a file in another", () => {
		write("greet/skills/tool");
		write("admin/skills/tool/SKILL.md");
		write("third/skills/tool");
		const owners = new Map<string, ArtifactOwner>();
		mergeEntryArtifacts(join(tmpDir, "greet"), artifactDir, "greet", owners);

		expect(() => mergeEntryArtifacts(join(tmpDir, "admin"), artifactDir, "admin", owners)).toThrow(
			'Build artifact "skills/tool" is written by both bin "greet" and "admin".',
		);
		rmSync(join(artifactDir, "skills", "tool"));
		owners.delete("skills/tool");
		mergeEntryArtifacts(join(tmpDir, "admin"), artifactDir, "admin", owners);
		expect(() => mergeEntryArtifacts(join(tmpDir, "third"), artifactDir, "third", owners)).toThrow(
			'Build artifact "skills/tool" is written by both bin "admin" and "third".',
		);
	});

	it("rejects unexpected directory links without copying outside contents", () => {
		write("outside/sentinel", "outside bytes");
		mkdirSync(join(tmpDir, "entry", "assets"), { recursive: true });
		symlinkSync(join(tmpDir, "outside"), join(tmpDir, "entry", "assets", "link"), "dir");
		expect(() =>
			mergeEntryArtifacts(join(tmpDir, "entry"), artifactDir, "legacy", new Map()),
		).toThrow(/regular files|symlink/);
		expect(existsSync(join(artifactDir, "assets", "link"))).toBe(false);
		expect(readFileSync(join(tmpDir, "outside", "sentinel"), "utf8")).toBe("outside bytes");
	});

	it("rejects a replaced entry root without reading linked files", () => {
		write("outside/sentinel", "outside bytes");
		symlinkSync(join(tmpDir, "outside"), join(tmpDir, "entry"), "dir");
		expect(() =>
			mergeEntryArtifacts(join(tmpDir, "entry"), artifactDir, "legacy", new Map()),
		).toThrow(/symlink/);
		expect(existsSync(join(artifactDir, "sentinel"))).toBe(false);
		expect(readFileSync(join(tmpDir, "outside/sentinel"), "utf8")).toBe("outside bytes");
	});

	it.each([
		["shared/Config.json", "shared/config.json"],
		["shared/Config", "shared/config/child"],
		["shared/Config/child", "shared/config"],
		["Shared/Config.json", "shared/config.json"],
	])("rejects portable cross-entry collision %s / %s", (first, second) => {
		write(`greet/${first}`);
		write(`admin/${second}`);
		const owners = new Map<string, ArtifactOwner>();
		mergeEntryArtifacts(join(tmpDir, "greet"), artifactDir, "greet", owners);
		expect(() => mergeEntryArtifacts(join(tmpDir, "admin"), artifactDir, "admin", owners)).toThrow(
			/both bin "greet" and "admin"/,
		);
		expect(readFileSync(join(artifactDir, first), "utf8")).toBe("x\n");
	});

	it("tolerates an entry whose hooks wrote nothing", () => {
		mergeEntryArtifacts(join(tmpDir, "missing"), artifactDir, "greet", new Map());
		expect(existsSync(artifactDir)).toBe(false);
	});
});
