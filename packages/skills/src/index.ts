// ────────────────────────────────────────────────────────────────────────────
// @crustjs/skills
// ────────────────────────────────────────────────────────────────────────────

export { writeSkills, writeSkillsFromSnapshot } from "./build.ts";
export type { WriteSkillsOptions } from "./build.ts";
export { detectInstalledAgents, getUniversalAgents } from "./agents.ts";
export type { AgentClass, AgentTarget, Scope } from "./agents.ts";
export { SkillConflictError, SkillSourceConflictError } from "./errors.ts";
export { skills } from "./extension.ts";
export type { SkillExtension } from "./extension.ts";
export { skillFiles } from "./skill-files.ts";
export { getSkillStatus, installSkill, uninstallSkill } from "./install.ts";
export { isValidSkillName } from "./skill-name.ts";
export { loadPackagedSkills, SkillSourceUnavailableError } from "./source.ts";
export type { PackagedSkill } from "./source.ts";

export type {
	AgentResult,
	InstallSkillOptions,
	InstallSkillResult,
	InstallStatus,
	SharedLinkResult,
	SkillFilesOptions,
	SkillLinkStatus,
	SkillOptions,
	SkillStatusOptions,
	SkillStatusResult,
	UninstallSkillOptions,
	UninstallSkillResult,
	UninstallStatus,
} from "./types.ts";
