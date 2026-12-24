import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { renderHelp } from "../../src/extensions/index.ts";
import { snapshot as snapshotApp, defineCommand } from "../../src/index.ts";
import { skills } from "../../src/skills/extension.ts";
import { skillFiles } from "../../src/skills/skill-files.ts";
import type { SkillFilesOptions } from "../../src/skills/types.ts";
import { buildArtifacts } from "../support/skills.ts";

let authored: string;

beforeEach(async () => {
	authored = join(await mkdtemp(join(tmpdir(), "crust-skill-files-")), "guide");
	await mkdir(authored);
	await writeFile(join(authored, "SKILL.md"), "---\nname: guide\ndescription: Guide\n---\n");
	await writeFile(join(authored, "content.md"), "authored\n");
});

afterEach(async () => {
	await rm(join(authored, ".."), { recursive: true, force: true });
});

function host() {
	return defineCommand("demo", { description: "Demo", version: "9.9.9" }).add(
		defineCommand("deploy", {
			description: "Deploy",
			sections: [{ title: "Agent procedure", body: "Run preview first.", only: [skillFiles] }],
		}).action(() => {}),
	);
}

it.each<[string, () => SkillFilesOptions, number]>([
	["the generated skill", () => ({}), 3],
	["authored skills alone", () => ({ generated: false, extras: [authored] }), 2],
	[
		"a renamed generated skill beside an authored one",
		() => ({ name: "demo-reference", description: "Command reference", extras: [authored] }),
		5,
	],
])("writes the files skills() writes for %s", async (_, options, expectedCount) => {
	const files = await buildArtifacts(host().extend(skillFiles(options())));
	const fromSkills = await buildArtifacts(host().extend(skills(options())));

	// The generated skill documents the application's commands, and only `skills()` adds one.
	const withoutSkillsCommand = [...fromSkills].flatMap(([path, content]) =>
		path.includes("commands/skills")
			? []
			: [
					[
						path,
						content
							.split("\n")
							.filter((line) => !/`(demo )?skills\b/.test(line))
							.join("\n"),
					],
				],
	);
	expect([...files]).toEqual(withoutSkillsCommand);
	expect(files.size).toBe(expectedCount);
});

it.each([
	["skillFiles()", skillFiles],
	["skills()", skills],
])(
	"%s resolves relative extras against the working directory it is called in",
	async (_, factory) => {
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(join(authored, ".."));
		const extension = factory({ generated: false, extras: ["guide"] });
		cwd.mockRestore();

		const files = await buildArtifacts(host().extend(extension));
		expect(files.get("skills/guide/content.md")).toBe("authored\n");
	},
);

it("adds no command and no help section, and is the skills renderer to command sections", async () => {
	const app = host().extend(skillFiles());
	const snapshot = await snapshotApp(app);

	expect(Object.keys(snapshot.subCommands)).toEqual(["deploy"]);
	expect(await renderHelp(snapshot)).not.toContain("Agent skills");
	expect(skillFiles.id).toBe(skills.id);
	expect((await buildArtifacts(app)).get("skills/demo/commands/deploy.md")).toContain(
		"## Agent procedure\nRun preview first.",
	);
});
