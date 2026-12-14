import type { Scope } from "./agents.ts";

/** Returns whether a symlink target carries Crust's skill ownership signature. */
export function isOwnedSkillLink(target: string, name: string): boolean {
	const segments = target.replaceAll("\\", "/").split("/").filter(Boolean);
	return segments.at(-2) === "skills" && segments.at(-1) === name;
}

export function skillLinkTarget(sourceDir: string, outputDir: string, scope: Scope): string {
	const pathModule = process.getBuiltinModule("node:path");
	return scope === "project"
		? pathModule.relative(pathModule.dirname(outputDir), sourceDir)
		: sourceDir;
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
