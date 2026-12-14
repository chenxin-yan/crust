import type { AgentTarget } from "./agents.ts";

export class SkillSourceConflictError extends Error {
	override readonly name = "SkillSourceConflictError";
	/** Printed by `json()` and MCP, so an agent can tell this failure from others without reading the message. */
	readonly code = "SKILL_SOURCE_CONFLICT";
	readonly skillName: string;

	constructor(skillName: string) {
		super(`Skill source name conflict: "${skillName}" is declared more than once.`);
		this.skillName = skillName;
	}
}

export interface SkillConflictDetails {
	/** Absent when the entry is the shared `.agents/skills/<name>` link. */
	agent?: AgentTarget;
	outputDir: string;
}

/** Refuses to overwrite an entry that is not owned by the requested skill. */
export class SkillConflictError extends Error {
	override readonly name = "SkillConflictError";
	/** Printed by `json()` and MCP, so an agent can tell this failure from others without reading the message. */
	readonly code = "SKILL_CONFLICT";
	readonly details: SkillConflictDetails;

	constructor(details: SkillConflictDetails) {
		super(
			`Skill conflict for ${details.agent ? `agent "${details.agent}"` : "the shared folder"}: entry "${details.outputDir}" is not owned by the requested skill.`,
		);
		this.details = details;
	}
}
