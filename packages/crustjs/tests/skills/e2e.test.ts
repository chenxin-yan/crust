import { lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import { Crust, defineCommand } from "../../src/index.ts";
import { writeSkills } from "../../src/skills/build.ts";
import { installSkill } from "../../src/skills/install.ts";
import { loadPackagedSkills } from "../../src/skills/source.ts";
import { withCwd } from "./fixtures.ts";

let tempRoot: string | undefined;

afterEach(async () => {
	if (tempRoot) {
		await rm(tempRoot, { recursive: true, force: true });
	}
});

describe("package-as-source pipeline", () => {
	it("builds once and links directly to the packaged source", async () => {
		tempRoot = await mkdtemp(join(tmpdir(), "crust-skills-e2e-"));
		const app = new Crust("demo", { description: "Demo CLI" })
			.action(() => {})
			.add(
				defineCommand("deploy", { description: "Deploy" }, (command) => command.action(() => {})),
			);
		const source = join(tempRoot, "package", "skills");
		await writeSkills({ app, outDir: source, version: "1.0.0" });

		// Discovery reads required Agent Skills frontmatter and validates the directory name.
		expect(loadPackagedSkills(source)).toMatchObject([{ name: "demo", description: "Demo CLI" }]);

		await withCwd(tempRoot, () =>
			installSkill({
				sourceDir: join(source, "demo"),
				agents: ["claude-code"],
				scope: "project",
			}),
		);

		const installed = join(tempRoot, ".claude", "skills", "demo");
		expect((await lstat(installed)).isSymbolicLink()).toBe(true);
		expect(await readFile(join(installed, "SKILL.md"), "utf8")).toContain("name: demo");
		expect(await readFile(join(installed, "commands", "deploy.md"), "utf8")).toContain(
			"# `demo deploy`",
		);
	});
});
