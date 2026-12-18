import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { runBuildHooks } from "../../tests/build-hooks.ts";
import { renderHelp } from "../extensions/index.ts";
import { snapshot as snapshotApp, Crust, defineCommand } from "../index.ts";
import type { AnyCrust } from "../index.ts";
import { skills } from "./extension.ts";
import { skillFiles } from "./skill-files.ts";
import type { SkillFilesOptions } from "./types.ts";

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
	return new Crust("demo", { description: "Demo", version: "9.9.9" }).add(
		defineCommand(
			"deploy",
			{
				description: "Deploy",
				sections: [{ title: "Agent procedure", body: "Run preview first.", only: [skillFiles] }],
			},
			(command) => command.action(() => {}),
		),
	);
}

/** Build hook output, keyed by artifact path with text content. */
async function buildArtifacts(app: AnyCrust): Promise<Map<string, string>> {
	const { files, error } = await runBuildHooks(app);
	if (error !== undefined) {
		throw new Error(error);
	}
	return files;
}

it.each<[string, () => SkillFilesOptions]>([
	["the generated skill", () => ({})],
	["authored skills alone", () => ({ generated: false, extras: [authored] })],
	[
		"a renamed generated skill beside an authored one",
		() => ({ name: "demo-reference", description: "Command reference", extras: [authored] }),
	],
])("writes the files skills() writes for %s", async (_, options) => {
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
	expect(files.size).toBeGreaterThan(0);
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
