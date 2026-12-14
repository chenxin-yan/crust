import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { withCwd } from "../../tests/skills/fixtures.ts";
import { Crust, defineCommand } from "../index.ts";
import { renderSkills, writeSkills } from "./build.ts";
import { SkillSourceConflictError } from "./errors.ts";

let tempRoot: string;

beforeEach(async () => {
	tempRoot = await mkdtemp(join(tmpdir(), "crust-write-skills-"));
});

afterEach(async () => {
	vi.restoreAllMocks();
	await rm(tempRoot, { recursive: true, force: true });
});

async function createBundle(name: string, description: string): Promise<string> {
	const sourceDir = join(tempRoot, name);
	await mkdir(join(sourceDir, "references"), { recursive: true });
	await writeFile(
		join(sourceDir, "SKILL.md"),
		`---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
	);
	await writeFile(join(sourceDir, "references", "guide.md"), "# Guide\n");
	return sourceDir;
}

function createApp() {
	return new Crust("demo", { description: "Demo CLI" })
		.action(() => {})
		.add(
			defineCommand(
				"serve",
				{
					description: "Start the server",
					sections: [
						{
							title: "Deployment",
							body: "Check the target environment first.",
						},
					],
				},
				(command) => command.action(() => {}),
			),
		);
}

describe("writeSkills", () => {
	it("writes generated and authored skills with source metadata", async () => {
		const bundleDir = await createBundle("deployment-guide", "Deployment guidance");
		const outDir = join(tempRoot, "skills");

		const artifacts = await writeSkills({
			app: createApp(),
			outDir,
			version: "1.2.3",
			extras: [bundleDir],
		});

		expect(artifacts).toEqual([
			join("deployment-guide", "SKILL.md"),
			join("deployment-guide", "references", "guide.md"),
			join("demo", "SKILL.md"),
			join("demo", "commands", "demo.md"),
			join("demo", "commands", "serve.md"),
		]);
		expect((await readdir(tempRoot)).toSorted()).toEqual(["deployment-guide", "skills"]);
		expect(await readFile(join(outDir, "demo", "SKILL.md"), "utf8")).toContain("name: demo");
		const serve = await readFile(join(outDir, "demo", "commands", "serve.md"), "utf8");
		expect(serve).toContain("# `demo serve`");
		expect(serve).toContain("## Deployment\nCheck the target environment first.");
		expect((await readdir(join(outDir, "demo"))).toSorted()).toEqual(["SKILL.md", "commands"]);
		expect(await readFile(join(outDir, "deployment-guide", "references", "guide.md"), "utf8")).toBe(
			"# Guide\n",
		);
		expect((await readdir(join(outDir, "deployment-guide"))).toSorted()).toEqual([
			"SKILL.md",
			"references",
		]);
	});

	it("supports overrides and replaces stale output", async () => {
		const outDir = join(tempRoot, "skills");
		await mkdir(join(outDir, "removed-skill"), { recursive: true });

		await writeSkills({
			app: createApp(),
			outDir,
			version: "2.0.0",
			name: "demo-reference",
			description: "Complete demo reference",
		});

		expect(await readdir(outDir)).toEqual(["demo-reference"]);
		const skillMd = await readFile(join(outDir, "demo-reference", "SKILL.md"), "utf8");
		expect(skillMd).toContain("name: demo-reference");
		expect(skillMd).toContain("description: Complete demo reference");
	});

	it("does not validate a generated skill that an authored skill replaces", async () => {
		const bundleDir = await createBundle("gyst", "Authored co-review workflow");
		const outDir = join(tempRoot, "skills");
		// No root description: generating this skill would fail, but it is replaced.
		const app = new Crust("gyst").action(() => {});

		await writeSkills({ app, outDir, extras: [bundleDir] });

		const skill = await readFile(join(outDir, "gyst", "SKILL.md"), "utf8");
		expect(skill).toContain("description: Authored co-review workflow");
	});

	it("rejects duplicate authored skill names", async () => {
		const first = await createBundle("guide", "First guide");
		const second = join(tempRoot, "other", "guide");
		await mkdir(second, { recursive: true });
		await writeFile(join(second, "SKILL.md"), "---\nname: guide\ndescription: Second guide\n---\n");
		const result = writeSkills({
			app: createApp(),
			outDir: join(tempRoot, "skills"),
			extras: [first, second],
		});

		await expect(result).rejects.toBeInstanceOf(SkillSourceConflictError);
		await expect(result).rejects.toMatchObject({
			skillName: "guide",
			code: "SKILL_SOURCE_CONFLICT",
		});
	});

	it("replaces a symlinked skill directory instead of writing through it", async () => {
		const authored = await createBundle("demo", "Hand-written demo skill");
		const outDir = join(tempRoot, "skills");
		await mkdir(outDir, { recursive: true });
		await symlink(authored, join(outDir, "demo"));

		await writeSkills({ app: createApp(), outDir, version: "1.0.0" });

		expect(await readFile(join(authored, "SKILL.md"), "utf8")).toContain(
			"description: Hand-written demo skill",
		);
		expect((await readdir(authored)).toSorted()).toEqual(["SKILL.md", "references"]);
		expect((await lstat(join(outDir, "demo"))).isSymbolicLink()).toBe(false);
		expect(await readFile(join(outDir, "demo", "SKILL.md"), "utf8")).toContain(
			"description: Demo CLI",
		);
	});

	it("rejects an extra skill directory nested inside outDir", async () => {
		const outDir = join(tempRoot, "skills");
		await mkdir(join(outDir, "nested"), { recursive: true });
		await writeFile(
			join(outDir, "nested", "SKILL.md"),
			"---\nname: nested\ndescription: Nested\n---\n",
		);

		const result = writeSkills({
			app: createApp(),
			outDir,
			version: "1.0.0",
			extras: [join(outDir, "nested")],
		});
		await expect(result).rejects.toThrow("overlap");
		expect(await readdir(join(outDir, "nested"))).toEqual(["SKILL.md"]);
	});

	it("rejects an extra skill directory inside outDir through a linked parent", async () => {
		const real = join(tempRoot, "real");
		const nested = join(real, "skills", "nested");
		await mkdir(nested, { recursive: true });
		await writeFile(join(nested, "SKILL.md"), "---\nname: nested\ndescription: Nested\n---\n");
		await symlink(real, join(tempRoot, "alias"));

		const result = writeSkills({
			app: createApp(),
			outDir: join(tempRoot, "alias", "skills"),
			extras: [nested],
		});
		await expect(result).rejects.toThrow("overlap");
		expect(await readdir(nested)).toEqual(["SKILL.md"]);
	});

	it("rejects an extra inside outDir spelled another way, on a filesystem without file IDs", async () => {
		const canonical = join(tempRoot, "canonical");
		// Another spelling of `canonical`, as a short name, `\\?\` or another normalization is.
		const alias = join(tempRoot, "alias");
		const nested = join(canonical, "skills", "nested");
		await mkdir(nested, { recursive: true });
		await writeFile(join(nested, "SKILL.md"), "---\nname: nested\ndescription: Nested\n---\n");
		await mkdir(join(alias, "skills"), { recursive: true });
		const fs = process.getBuiltinModule("node:fs");
		const { lstatSync, realpathSync } = fs;
		const { native } = realpathSync;
		vi.spyOn(fs, "lstatSync").mockImplementation((path, options) => {
			const stats = lstatSync(path, options);
			return stats && Object.assign(stats, { ino: 0n });
		});
		vi.spyOn(realpathSync, "native").mockImplementation((path, options) =>
			native(String(path).replace(alias, canonical), options),
		);

		const result = writeSkills({
			app: createApp(),
			outDir: join(alias, "skills"),
			extras: [nested],
		});
		await expect(result).rejects.toThrow("overlap");
		expect(await readdir(nested)).toEqual(["SKILL.md"]);
	});

	it("rejects an outDir inside an extra skill directory", async () => {
		const authored = await createBundle("guide", "Guide");
		const outDir = join(authored, "skills");
		await mkdir(outDir);
		await writeFile(join(outDir, "notes.md"), "keep");

		const result = writeSkills({ app: createApp(), outDir, extras: [authored] });
		await expect(result).rejects.toThrow("overlap");
		expect(await readFile(join(outDir, "notes.md"), "utf8")).toBe("keep");
	});

	it("rejects a linked extra whose own entry is inside outDir through a linked parent", async () => {
		const authored = await createBundle("guide", "Guide");
		const entry = join(tempRoot, "work", "skills", "authored");
		await mkdir(join(tempRoot, "work", "skills"), { recursive: true });
		await symlink(authored, entry);
		await symlink(join(tempRoot, "work"), join(tempRoot, "alias"));

		const result = writeSkills({
			app: createApp(),
			outDir: join(tempRoot, "alias", "skills"),
			extras: [entry],
		});
		await expect(result).rejects.toThrow("overlap");
		expect((await lstat(entry)).isSymbolicLink()).toBe(true);
	});

	it("rejects an extra that resolves through a link inside outDir", async () => {
		const authored = await createBundle("guide", "Guide");
		const outDir = join(tempRoot, "out", "skills");
		await mkdir(outDir, { recursive: true });
		await symlink(authored, join(outDir, "mid"));
		// The extra and its final target are both outside outDir; only the middle link is inside.
		const extra = join(tempRoot, "links", "guide");
		await mkdir(join(tempRoot, "links"));
		await symlink(join("..", "out", "skills", "mid"), extra);

		const result = writeSkills({ app: createApp(), outDir, extras: [extra] });
		await expect(result).rejects.toThrow("overlap");
		expect(await readFile(join(extra, "SKILL.md"), "utf8")).toContain("name: guide");
	});

	it.each([
		["runs through a file", "notes.md/guide"],
		["is a symlink loop", "loop-a"],
	])("names an extra that %s as not accessible, and keeps outDir", async (_case, extra) => {
		const outDir = join(tempRoot, "out", "skills");
		await mkdir(outDir, { recursive: true });
		await writeFile(join(outDir, "notes.md"), "keep");
		await writeFile(join(tempRoot, "notes.md"), "x");
		await symlink("loop-b", join(tempRoot, "loop-a"));
		await symlink("loop-a", join(tempRoot, "loop-b"));

		const result = writeSkills({ app: createApp(), outDir, extras: [join(tempRoot, extra)] });
		await expect(result).rejects.toThrow("does not exist or is not accessible");
		expect(await readFile(join(outDir, "notes.md"), "utf8")).toBe("keep");
	});

	it("refuses an outDir that reaches the working directory through a linked parent", async () => {
		const project = join(tempRoot, "work", "skills");
		await mkdir(project, { recursive: true });
		await writeFile(join(project, "precious.txt"), "keep");
		await symlink(join(tempRoot, "work"), join(tempRoot, "alias"));

		const result = withCwd(project, () =>
			writeSkills({ app: createApp(), outDir: join(tempRoot, "alias", "skills") }),
		);
		await expect(result).rejects.toThrow("Refusing to replace");
		expect(await readFile(join(project, "precious.txt"), "utf8")).toBe("keep");
	});

	it("requires a generated skill description", async () => {
		const outDir = join(tempRoot, "skills");
		const app = new Crust("demo").action(() => {});

		await expect(writeSkills({ app, outDir, version: "1.0.0" })).rejects.toThrow(
			"requires a description",
		);
		await expect(readdir(outDir)).rejects.toThrow("ENOENT");
	});

	it("requires the package skills directory layout", async () => {
		const outDir = join(tempRoot, "agent-skills");

		await expect(writeSkills({ app: createApp(), outDir, version: "1.0.0" })).rejects.toThrow(
			'must be named "skills"',
		);
		await expect(readdir(outDir)).rejects.toThrow("ENOENT");
	});

	it.each([
		["../../../escaped", '"../../../escaped"'],
		[String.raw`..\..\escaped`, String.raw`"..\..\escaped"`],
		["..", '".."'],
		["con", '"con"'],
		["NUL.txt", '"NUL.txt"'],
		["COM\u00b9", '"COM\u00b9"'],
		["stream:name", '"stream:name"'],
		["bad\u0001name", '"bad\u0001name"'],
	])("rejects command name %s that is not one portable file segment", async (name, quoted) => {
		const outDir = join(tempRoot, "out", "skills");
		await mkdir(join(outDir, "previous"), { recursive: true });
		const app = createApp().add(defineCommand(name, (command) => command.action(() => {})));

		const result = writeSkills({ app, outDir, version: "1.0.0" });
		await expect(result).rejects.toThrow(`Cannot generate skills for command name ${quoted}`);
		expect(await readdir(outDir)).toEqual(["previous"]);
		expect((await readdir(tempRoot)).toSorted()).toEqual(["out"]);
		expect(await readdir(join(tempRoot, "out"))).toEqual(["skills"]);
	});

	it("rejects distinct commands that render to one file before replacing output", async () => {
		const outDir = join(tempRoot, "skills");
		await mkdir(join(outDir, "previous"), { recursive: true });
		const app = createApp()
			.add(defineCommand("Foo", (command) => command.action(() => {})))
			.add(defineCommand("foo", (command) => command.action(() => {})));

		const result = writeSkills({ app, outDir, version: "1.0.0" });
		await expect(result).rejects.toThrow(
			'Cannot generate skills: commands "demo Foo" and "demo foo" both render to "commands/foo.md".',
		);
		expect(await readdir(outDir)).toEqual(["previous"]);
	});

	it("rejects a command file that collides with a nested command directory", async () => {
		const outDir = join(tempRoot, "skills");
		const app = createApp()
			.add(defineCommand("x", (command) => command.action(() => {})))
			.add(
				defineCommand("x.md", (command) =>
					command.add(defineCommand("y", (child) => child.action(() => {}))),
				),
			);

		await expect(writeSkills({ app, outDir, version: "1.0.0" })).rejects.toThrow(
			'Cannot generate skills: commands "demo x" and "demo x.md" both render to "commands/x.md".',
		);
		await expect(readdir(outDir)).rejects.toThrow("ENOENT");
	});

	it.each([
		["file", false],
		["file", true],
		["directory", false],
		["directory", true],
	] as const)("rejects Unicode-equivalent file/%s paths (reversed: %s)", async (kind, reverse) => {
		const outDir = join(tempRoot, "skills");
		await mkdir(outDir, { recursive: true });
		await writeFile(join(outDir, "previous.md"), "Keep this output");
		const leaf = defineCommand("\u00e9", (command) => command.action(() => {}));
		const other =
			kind === "file"
				? defineCommand("e\u0301", (command) => command.action(() => {}))
				: defineCommand("e\u0301.md", (command) =>
						command.add(defineCommand("child", (child) => child.action(() => {}))),
					);
		const app = reverse ? createApp().add(other).add(leaf) : createApp().add(leaf).add(other);

		await expect(writeSkills({ app, outDir })).rejects.toThrow("both render to");
		expect(await readdir(outDir)).toEqual(["previous.md"]);
		expect(await readFile(join(outDir, "previous.md"), "utf8")).toBe("Keep this output");
	});

	it("accepts a trailing-dot leaf, whose generated file name does not end in a dot", async () => {
		const outDir = join(tempRoot, "skills");
		const app = createApp().add(defineCommand("trailing.", (command) => command.action(() => {})));

		const artifacts = await writeSkills({ app, outDir });

		expect(artifacts).toContain(join("demo", "commands", "trailing..md"));
		expect(await readFile(join(outDir, "demo", "commands", "trailing..md"), "utf8")).toContain(
			"# `demo trailing.`",
		);
	});

	it("rejects a trailing-dot group, whose generated directory name ends in a dot", async () => {
		const outDir = join(tempRoot, "skills");
		await mkdir(outDir, { recursive: true });
		await writeFile(join(outDir, "previous.md"), "Keep this output");
		const app = createApp().add(
			defineCommand("trailing.", (command) =>
				command.add(defineCommand("child", (child) => child.action(() => {}))),
			),
		);

		await expect(writeSkills({ app, outDir })).rejects.toThrow(
			'Cannot generate skills for command name "trailing.": generated name "trailing." is not a portable file name',
		);
		expect(await readdir(outDir)).toEqual(["previous.md"]);
		expect(await readFile(join(outDir, "previous.md"), "utf8")).toBe("Keep this output");
	});

	it("preserves noncolliding Unicode paths and accepts nonreserved Windows names", async () => {
		const outDir = join(tempRoot, "skills");
		const names = ["e\u0301", "console", "com10", "lpt0"];
		// A reassigned `let app` cannot absorb new sibling names (builder state is structural),
		// so add the dynamic definitions in one call.
		const app = createApp().add(
			...names.map((name) => defineCommand(name, (command) => command.action(() => {}))),
		);

		const artifacts = await writeSkills({ app, outDir });
		for (const name of names) {
			expect(artifacts).toContain(join("demo", "commands", `${name}.md`));
			expect(await readFile(join(outDir, "demo", "commands", `${name}.md`), "utf8")).toContain(
				`# \`demo ${name}\``,
			);
		}
	});

	it("rejects an invalid skill name before writing", async () => {
		const outDir = join(tempRoot, "skills");

		const result = writeSkills({ app: createApp(), outDir, version: "1.0.0", name: "Bad_Name" });
		await expect(result).rejects.toThrow('Invalid skill name "Bad_Name"');
		await expect(readdir(outDir)).rejects.toThrow("ENOENT");
	});
});

describe("renderSkills", () => {
	it("renders only authored skills without a snapshot", async () => {
		const bundleDir = await createBundle("guide", "Authored guidance");

		const files = await renderSkills(undefined, { extras: [bundleDir] });

		expect(files.map((file) => file.path)).toEqual([
			join("guide", "SKILL.md"),
			join("guide", "references", "guide.md"),
		]);
		await expect(renderSkills(undefined, {})).rejects.toThrow("Nothing to write");
	});
});
