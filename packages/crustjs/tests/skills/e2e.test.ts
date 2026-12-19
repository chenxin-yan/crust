import { spawnSync } from "node:child_process";
import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	readlink,
	realpath,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { bundleBudget } from "../../../crust/tests/perf-budget.ts";
import { Crust, defineCommand } from "../../src/index.ts";
import { writeSkills } from "../../src/skills/build.ts";
import { installSkill } from "../../src/skills/install.ts";
import { loadPackagedSkills } from "../../src/skills/source.ts";
import { stubAgentOverridesUnset, withCwd } from "./fixtures.ts";

let tempRoot: string | undefined;

afterEach(async () => {
	vi.unstubAllEnvs();
	if (tempRoot) {
		await rm(tempRoot, { recursive: true, force: true });
	}
});

describe("package-as-source pipeline", () => {
	it.each(["install", "repair"])(
		"skills %s normalizes live store links and follows a hoisted upgrade",
		async (action) => {
			stubAgentOverridesUnset();
			tempRoot = await realpath(await mkdtemp(join(tmpdir(), "crust-skills-store-")));
			const project = join(tempRoot, "packages", "app");
			const home = join(tempRoot, "home");
			const pkg = join(tempRoot, "node_modules", "@example", "tool");
			const v1 = join(tempRoot, "store", "tool@1", "node_modules", "@example", "tool");
			const v2 = join(tempRoot, "store", "tool@2", "node_modules", "@example", "tool");
			const shared = join(project, ".agents", "skills", "demo");
			const agent = join(project, ".claude", "skills", "demo");
			const cli = join(v1, "bin", "tool.js");
			for (const dir of [home, project, dirname(pkg), dirname(cli)]) {
				await mkdir(dir, { recursive: true });
			}
			for (const [index, dir] of [v1, v2].entries()) {
				await mkdir(join(dir, "skills", "demo"), { recursive: true });
				await writeFile(
					join(dir, "package.json"),
					JSON.stringify({ name: "@example/tool", version: `${index + 1}.0.0`, type: "module" }),
				);
				await writeFile(
					join(dir, "skills", "demo", "SKILL.md"),
					`---\nname: demo\ndescription: Version ${index + 1}\n---\n`,
				);
			}
			const { text } = bundleBudget({
				name: "skills",
				target: "node",
				define: { __CRUST_BUILT__: "true" },
				source: `import { Crust, execute } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs")))};
import { skills } from ${JSON.stringify(fileURLToPath(import.meta.resolve("crustjs/skills")))};
await execute(new Crust("tool").extend(skills()).action(() => {}));`,
			});
			await writeFile(cli, text);
			const run = (...args: Array<string>) => {
				const result = spawnSync(process.execPath, [cli, ...args], {
					cwd: project,
					encoding: "utf8",
					timeout: 5000,
					env: { ...process.env, HOME: home, USERPROFILE: home },
				});
				expect(result.status, result.stderr).toBe(0);
			};

			// A different installed copy is not the source, even with the same package and skill names.
			await symlink(v2, pkg, "dir");
			run("skills", "install", "--scope", "project", "--agent", "claude-code");
			const physical = join(v1, "skills", "demo");
			expect(await readlink(shared)).toBe(relative(dirname(shared), physical));
			await rm(pkg);
			await symlink(v1, pkg, "dir");
			run("skills", "install", "--scope", "global", "--agent", "codex");
			expect(await readlink(join(home, ".agents", "skills", "demo"))).toBe(physical);

			// A broken shared link repairs through the dependency. A live one is left for explicit repair.
			await rm(shared);
			await symlink(join(tempRoot, "gone", "skills", "demo"), shared, "dir");
			run();
			const logical = relative(dirname(shared), join(pkg, "skills", "demo"));
			expect(await readlink(shared)).toBe(logical);
			for (const link of [shared, agent]) {
				await rm(link);
				await symlink(relative(dirname(link), physical), link, "dir");
			}
			const foreign = join(project, ".kiro", "skills", "demo");
			await mkdir(dirname(foreign), { recursive: true });
			await symlink(v1, foreign, "dir");
			run();
			expect(await readlink(shared)).toBe(relative(dirname(shared), physical));

			run(
				"skills",
				action,
				"--scope",
				"project",
				...(action === "install" ? ["--agent", "claude-code", "--agent", "kiro-cli"] : []),
			);
			expect(await readlink(shared)).toBe(logical);
			expect(await readlink(agent)).toBe(relative(dirname(agent), shared));
			expect(await readlink(foreign)).toBe(v1);
			await rm(pkg);
			await symlink(v2, pkg, "dir");
			await rm(v1, { recursive: true });
			expect(await readFile(join(agent, "SKILL.md"), "utf8")).toContain("Version 2");
		},
	);

	it("builds, discovers and reads a packaged skill through an agent link", async () => {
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
