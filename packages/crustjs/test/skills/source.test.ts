import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { loadPackagedSkills, SkillSourceUnavailableError } from "../../src/skills/source.ts";

let tempRoot: string;

beforeEach(async () => {
	tempRoot = await mkdtemp(join(tmpdir(), "crust-skill-source-"));
});

afterEach(async () => {
	await rm(tempRoot, { recursive: true, force: true });
});

async function writeSkill(root: string, dirName: string, declaredName = dirName): Promise<void> {
	const dir = join(root, dirName);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "SKILL.md"),
		`---\nname: ${declaredName}\ndescription: ${declaredName} skill\n---\n`,
	);
}

describe("packaged skill sources", () => {
	it("reports a missing root as not built yet, naming the path", () => {
		const root = join(tempRoot, "missing", "skills");
		const load = () => loadPackagedSkills(root);
		expect(load).toThrow(SkillSourceUnavailableError);
		expect(load).toThrow(expect.objectContaining({ code: "SKILL_SOURCE_UNAVAILABLE" }));
		expect(load).toThrow(`Packaged skills not found at "${root}". Run \`crust build\` first.`);
		expect(() => loadPackagedSkills("")).toThrow("Path cannot be empty");
	});

	it("rejects empty, invalid, and mismatched skill sources", async () => {
		const empty = join(tempRoot, "empty");
		await mkdir(empty);
		expect(() => loadPackagedSkills(empty)).toThrow("do not contain any skill directories");

		const invalid = join(tempRoot, "invalid");
		await mkdir(join(invalid, "demo"), { recursive: true });
		expect(() => loadPackagedSkills(invalid)).toThrow("do not contain any skill directories");

		await writeSkill(invalid, "demo", "other");
		expect(() => loadPackagedSkills(invalid)).toThrow('declares name "other"');
	});

	it("skips directories without SKILL.md instead of failing valid skills", async () => {
		const root = join(tempRoot, "skills");
		await writeSkill(root, "demo");
		await mkdir(join(root, "__MACOSX"), { recursive: true });
		expect(loadPackagedSkills(root)).toMatchObject([{ name: "demo" }]);
	});

	it("lists skills by name regardless of read order", async ({ onTestFinished }) => {
		const root = join(tempRoot, "skills");
		for (const name of ["kilo", "delta", "zulu", "alpha", "mike", "bravo"]) {
			await writeSkill(root, name);
		}
		// Node lists a directory sorted on POSIX; reversed, the order the code returns is its own.
		// `vi.mock` would not reach it: the code gets the module with `process.getBuiltinModule`.
		const fs = process.getBuiltinModule("node:fs");
		const { readdirSync } = fs;
		const reversedReaddirSync = vi
			.spyOn(fs, "readdirSync")
			.mockImplementation((...args: Parameters<typeof readdirSync>) =>
				readdirSync(...args).toReversed(),
			);
		onTestFinished(() => {
			reversedReaddirSync.mockRestore();
		});

		expect(loadPackagedSkills(root).map((skill) => skill.name)).toEqual([
			"alpha",
			"bravo",
			"delta",
			"kilo",
			"mike",
			"zulu",
		]);
		expect(reversedReaddirSync).toHaveBeenCalled();
	});
});
