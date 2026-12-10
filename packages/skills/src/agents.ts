// ────────────────────────────────────────────────────────────────────────────
// Agent path resolution and detection
// ────────────────────────────────────────────────────────────────────────────

import { AGENT_IDS, AGENTS } from "./agents.generated.ts";
import { sharedSkillsDir } from "./link.ts";

export type AgentClass = "universal" | "additional";
export type Scope = "global" | "project";

/** An agent id from the `skills` package's registry, snapshotted in `agents.generated.ts`. */
export type AgentTarget = (typeof AGENT_IDS)[number];

const UNIVERSAL_SKILLS_DIR = ".agents/skills";

/**
 * All agent targets supported by `@crustjs/skills`.
 *
 * @internal
 */
export const ALL_AGENTS: ReadonlyArray<AgentTarget> = AGENT_IDS;

/**
 * Human-readable label of an agent target.
 *
 * @internal
 */
export function agentLabel(agent: AgentTarget): string {
	return AGENTS[agent][0];
}

function agentClass(agent: AgentTarget): AgentClass {
	const [, projectDir, globalDir] = AGENTS[agent];
	return projectDir === UNIVERSAL_SKILLS_DIR && globalDir === UNIVERSAL_SKILLS_DIR
		? "universal"
		: "additional";
}

// Annotated, so every id of AGENT_IDS must have a row.
const AGENT_ROWS: Readonly<
	Record<
		AgentTarget,
		readonly [
			label: string,
			projectDir: string,
			globalDir: string | null,
			overrideVariable?: string,
			overrideDir?: string,
		]
	>
> = AGENTS;

/**
 * Absolute global skills directory, or `undefined` when the agent has none. A non-blank override
 * value replaces the home-relative directory; it is trimmed, as upstream does for every override
 * except `XDG_CONFIG_HOME`, and a relative value resolves against the working directory, so
 * folders always compare in one absolute form.
 */
function globalSkillsDir(agent: AgentTarget): string | undefined {
	const [, , dir, overrideVariable, overrideDir = ""] = AGENT_ROWS[agent];
	const override = overrideVariable && process.env[overrideVariable]?.trim();
	const pathModule = process.getBuiltinModule("node:path");
	if (override) {
		return pathModule.resolve(override, overrideDir);
	}
	return dir === null
		? undefined
		: pathModule.join(process.getBuiltinModule("node:os").homedir(), dir);
}

/** Returns agents that use the canonical `.agents/skills` layout. */
export function getUniversalAgents(): Array<AgentTarget> {
	return ALL_AGENTS.filter((agent) => agentClass(agent) === "universal");
}

/**
 * Returns agents that do not use the canonical layout at both scopes.
 *
 * @internal
 */
function getAdditionalAgents(): Array<AgentTarget> {
	return ALL_AGENTS.filter((agent) => agentClass(agent) === "additional");
}

/**
 * Whether the agent has a skills directory at `scope`; some have none at global scope.
 *
 * @internal
 */
export function isAgentAvailable(agent: AgentTarget, scope: Scope): boolean {
	return scope === "project" || AGENTS[agent][2] !== null;
}

/**
 * Agents with a skills directory at `scope`.
 *
 * @internal
 */
export function getScopeAgents(scope: Scope): Array<AgentTarget> {
	return ALL_AGENTS.filter((agent) => isAgentAvailable(agent, scope));
}

/**
 * Whether the agent reads the shared `.agents/skills` folder at `scope`, so it needs no link of its own.
 *
 * @internal
 */
export function readsSharedFolder(agent: AgentTarget, scope: Scope): boolean {
	return (
		isAgentAvailable(agent, scope) &&
		process.getBuiltinModule("node:path").dirname(resolveAgentPath(agent, scope, "_")) ===
			sharedSkillsDir(scope)
	);
}

/**
 * The folder whose presence shows an agent is installed: the one containing its global
 * skills directory, unless that is the home directory or the shared `~/.agents`, which
 * exist for unrelated reasons.
 *
 * @internal
 */
export function agentDetectionFolder(skillsDir: string, home: string): string | undefined {
	const pathModule = process.getBuiltinModule("node:path");
	const folder = pathModule.dirname(skillsDir);
	return folder === home || folder === pathModule.join(home, ".agents") ? undefined : folder;
}

/**
 * Detects installed non-universal agents by the folder containing their global skills
 * directory, such as `~/.claude` for `~/.claude/skills`. Project folders are not consulted.
 * Universal agents are not detected: they read the shared folder, which is always linked.
 */
export async function detectInstalledAgents(): Promise<Array<AgentTarget>> {
	const home = process.getBuiltinModule("node:os").homedir();
	const { existsSync } = process.getBuiltinModule("node:fs");
	return getAdditionalAgents().filter((agent) => {
		const skillsDir = globalSkillsDir(agent);
		const folder = skillsDir === undefined ? undefined : agentDetectionFolder(skillsDir, home);
		return folder !== undefined && existsSync(folder);
	});
}

/**
 * Resolves the filesystem path for a skill installation.
 *
 * @internal
 */
export function resolveAgentPath(agent: AgentTarget, scope: Scope, name: string): string {
	const pathModule = process.getBuiltinModule("node:path");
	if (scope === "project") {
		return pathModule.join(process.cwd(), AGENTS[agent][1], name);
	}
	const skillsDir = globalSkillsDir(agent);
	if (skillsDir === undefined) {
		throw new Error(
			`Agent "${agent}" (${agentLabel(agent)}) has no global skills directory; use project scope.`,
		);
	}
	return pathModule.join(skillsDir, name);
}
