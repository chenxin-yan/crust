import { spawnSync } from "node:child_process";
import {
	existsSync,
	globSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import { expect, it } from "vite-plus/test";

import catalog from "../../../../skills.sh.json" with { type: "json" };
import { loadBundleFiles } from "../../src/skills/bundle.ts";
import { isValidSkillName } from "../../src/skills/skill-name.ts";

const repo = resolve(import.meta.dirname, "../../../..");

it("lists every authored package skill once and ships its references inside the skill", async () => {
	const names = new Set(["crust"]); // Reserved for the build CLI's generated operating skill.
	const paths = new Set<string>();
	for (const file of globSync("packages/*/skills/*/SKILL.md", { cwd: repo })) {
		const folder = dirname(resolve(repo, file));
		const container = dirname(folder);
		paths.add(`./${relative(repo, container).replaceAll("\\", "/")}`);
		const {
			frontmatter: { name },
			files,
		} = await loadBundleFiles(folder);
		expect(isValidSkillName(name), file).toBe(true);
		expect(name).toBe(basename(folder));
		expect(names.has(name), name).toBe(false);
		names.add(name);
		const manifest = parseJsonText(readFileSync(join(container, "../package.json"), "utf8"));
		expect(isJsonObject(manifest) && manifest.files, file).toContain("skills");
		for (const { path, content } of files) {
			if (!path.endsWith(".md")) {
				continue;
			}
			for (const [, href] of content.toString().matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
				if (!href || href.includes("://")) {
					continue;
				}
				const target = resolve(folder, dirname(path), href);
				expect(
					files.some((entry) => resolve(folder, entry.path) === target),
					`${file}: ${path} → ${href}`,
				).toBe(true);
			}
		}
	}
	expect(catalog.paths.toSorted()).toEqual([...paths].toSorted());
});

it("syncs the packed framework and direct libraries, not their transitive skills", () => {
	const cwd = mkdtempSync(join(tmpdir(), "crust-authoring-"));
	const modules = join(cwd, "node_modules");
	const skills = join(cwd, ".agents/skills");
	const cli = fileURLToPath(import.meta.resolve("skills/bin/cli.mjs"));
	function sync(...flags: Array<string>) {
		const result = spawnSync(
			process.execPath,
			[cli, "sync", "-a", "codex", "--no-remote", "-y", ...flags],
			{
				cwd,
				timeout: 10_000,
				encoding: "utf8",
				env: {
					...process.env,
					HOME: cwd,
					USERPROFILE: cwd,
					XDG_CONFIG_HOME: cwd,
					DISABLE_TELEMETRY: "1",
				},
			},
		);
		expect(result.status, result.stdout + result.stderr).toBe(0);
	}
	try {
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({ dependencies: { crustjs: "*", "@crustjs/prompts": "*" } }),
		);
		for (const [folder, name] of [
			["crustjs", "crustjs"],
			["prompts", "@crustjs/prompts"],
			["style", "@crustjs/style"],
		] as const) {
			const dest = join(modules, name);
			mkdirSync(dest, { recursive: true });
			const tarball = join(cwd, folder + ".tgz");
			const pack = spawnSync("pnpm", ["pack", "--ignore-scripts", "--out", tarball], {
				cwd: join(repo, "packages", folder),
				timeout: 20_000,
				encoding: "utf8",
			});
			expect(pack.status, pack.stdout + pack.stderr).toBe(0);
			const unpack = spawnSync("tar", ["-xzf", tarball, "-C", dest, "--strip-components=1"], {
				timeout: 10_000,
				encoding: "utf8",
			});
			expect(unpack.status, unpack.stderr).toBe(0);
		}
		sync("--no-frozen-lockfile");
		expect(realpathSync(join(skills, "crustjs"))).toBe(
			realpathSync(join(modules, "crustjs/skills/crustjs")),
		);
		expect(existsSync(join(skills, "crust-prompts/SKILL.md"))).toBe(true);
		expect(existsSync(join(modules, "@crustjs/style/skills/crust-style/SKILL.md"))).toBe(true);
		expect(existsSync(join(skills, "crust-style"))).toBe(false);
		rmSync(skills, { recursive: true });
		sync("--frozen-lockfile");
		expect(existsSync(join(skills, "crustjs/SKILL.md"))).toBe(true);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}, 100_000);
