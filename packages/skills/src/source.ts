import type { Dirent } from "node:fs";

import { artifactPath } from "@crustjs/utils/artifacts";
import { isErrnoException } from "@crustjs/utils/error";
import { resolvePathLike } from "@crustjs/utils/path";

import { probeFrontmatter, requireSkillFrontmatter, SKILL_MD } from "./bundle.ts";

/** Artifact directory the skills Extension builds into and reads from. */
export const SKILLS_ARTIFACT = "skills";

/** The packaged skills root is missing or holds no skills: the CLI has not been built yet. */
export class SkillSourceUnavailableError extends Error {
	override readonly name = "SkillSourceUnavailableError";
	/** Printed by `json()` and MCP, so an agent can tell this failure from others without reading the message. */
	readonly code = "SKILL_SOURCE_UNAVAILABLE";
}

export interface PackagedSkill {
	readonly sourceDir: string;
	readonly name: string;
	readonly description: string;
}

export function readSkillFrontmatter(
	sourceDir: string,
): Pick<PackagedSkill, "name" | "description"> {
	const pathModule = process.getBuiltinModule("node:path");
	let content: string;
	try {
		content = process
			.getBuiltinModule("node:fs")
			.readFileSync(pathModule.join(sourceDir, SKILL_MD), "utf8");
	} catch (error) {
		// ENOENT: the directory is not a skill; anything else (EACCES, EISDIR) is unexpected.
		if (!isErrnoException(error) || error.code !== "ENOENT") {
			throw error;
		}
		throw new Error(`Skill source directory "${sourceDir}" is missing SKILL.md.`, { cause: error });
	}
	const subject = `Skill source directory "${sourceDir}"`;
	return requireSkillFrontmatter(probeFrontmatter(content, subject), subject);
}

export function packagedSkillEntries(root: string): Array<Dirent> {
	try {
		return process.getBuiltinModule("node:fs").readdirSync(root, { withFileTypes: true });
	} catch (error) {
		// ENOENT/ENOTDIR: not built yet; help and auto-repair degrade on this typed
		// error. Anything else (EACCES) is a real read failure and surfaces as-is.
		if (!isErrnoException(error) || (error.code !== "ENOENT" && error.code !== "ENOTDIR")) {
			throw error;
		}
		throw new SkillSourceUnavailableError(
			`Packaged skills not found at "${root}". Run \`crust build\` first.`,
			{ cause: error },
		);
	}
}

/**
 * Reads every self-describing skill directory under `path`, which defaults to the
 * skills shipped with this CLI. A relative path resolves against the working directory.
 */
export function loadPackagedSkills(
	path: string = artifactPath(SKILLS_ARTIFACT),
): ReadonlyArray<PackagedSkill> {
	const { existsSync } = process.getBuiltinModule("node:fs");
	const pathModule = process.getBuiltinModule("node:path");
	const root = resolvePathLike(path);
	const entries = packagedSkillEntries(root);
	const skills: Array<PackagedSkill> = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) {
			continue;
		}
		const sourceDir = pathModule.join(root, entry.name);
		// Cruft directories (__MACOSX, editor droppings) must not take down every
		// valid skill; only a directory that claims to be a skill is validated.
		if (!existsSync(pathModule.join(sourceDir, SKILL_MD))) {
			continue;
		}
		const frontmatter = readSkillFrontmatter(sourceDir);
		if (frontmatter.name !== entry.name) {
			throw new Error(
				`Skill source directory "${sourceDir}" declares name "${frontmatter.name}" in SKILL.md.`,
			);
		}
		skills.push({ sourceDir, name: frontmatter.name, description: frontmatter.description });
	}
	if (skills.length === 0) {
		throw new SkillSourceUnavailableError(
			`Packaged skills at "${root}" do not contain any skill directories. Run \`crust build\` first.`,
		);
	}
	// Names `crust build` accepts are lowercase ASCII and unique, so localeCompare would load ICU
	// collation (tens of millions of instructions on Node) for the same order. A custom root's other
	// names sort by code unit (`Beta` before `alpha`); `isValidSkillName` rejects them at install.
	return skills.toSorted((a, b) => (a.name < b.name ? -1 : 1));
}
