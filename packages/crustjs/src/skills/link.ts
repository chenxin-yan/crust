import type { Scope } from "./agents.ts";

/** Returns whether a symlink target carries Crust's skill ownership signature. */
export function isOwnedSkillLink(target: string, name: string): boolean {
	const segments = target.replaceAll("\\", "/").split("/").filter(Boolean);
	return segments.at(-2) === "skills" && segments.at(-1) === name;
}

export function skillLinkTarget(sourceDir: string, parent: string, scope: Scope): string {
	if (scope === "global") {
		return sourceDir;
	}
	const pathModule = process.getBuiltinModule("node:path");
	// Keep the ownership suffix even when the link lives inside the target's skills folder.
	const skills = pathModule.dirname(sourceDir);
	return pathModule.join(
		pathModule.relative(parent, pathModule.dirname(skills)),
		pathModule.basename(skills),
		pathModule.basename(sourceDir),
	);
}

/** @internal */
export function resolveEffectiveScope(scope: Scope): Scope {
	return scope === "project" && process.cwd() === process.getBuiltinModule("node:os").homedir()
		? "global"
		: scope;
}

/**
 * The shared `.agents/skills` folder: it holds the only link to the packaged skill, and
 * agents with a folder of their own link to it.
 *
 * @internal
 */
export function sharedSkillsDir(scope: Scope): string {
	const root = scope === "project" ? process.cwd() : process.getBuiltinModule("node:os").homedir();
	return process.getBuiltinModule("node:path").join(root, ".agents", "skills");
}
