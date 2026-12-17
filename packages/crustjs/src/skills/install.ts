import { isErrnoException } from "@crustjs/utils/error";
import { removalReaches, resolvePathLike } from "@crustjs/utils/path";

import { detectInstalledAgents, getScopeAgents, resolveAgentPath } from "./agents.ts";
import type { AgentTarget, Scope } from "./agents.ts";
import { SkillConflictError } from "./errors.ts";
import {
	isOwnedSkillLink,
	resolveEffectiveScope,
	sharedSkillsDir,
	skillLinkTarget,
} from "./link.ts";
import { isValidSkillName } from "./skill-name.ts";
import { readSkillFrontmatter } from "./source.ts";
import type {
	AgentResult,
	InstallStatus,
	InstallSkillOptions,
	InstallSkillResult,
	SkillLinkStatus,
	SkillStatusOptions,
	SkillStatusResult,
	UninstallSkillOptions,
	UninstallSkillResult,
} from "./types.ts";

/** @internal */
export function groupAgentsByOutputDir(
	agents: ReadonlyArray<AgentTarget>,
	scope: Scope,
	name: string,
): Map<string, [AgentTarget, ...Array<AgentTarget>]> {
	const groups = new Map<string, [AgentTarget, ...Array<AgentTarget>]>();
	for (const agent of agents) {
		const outputDir = resolveAgentPath(agent, scope, name);
		const group = groups.get(outputDir);
		if (group === undefined) {
			groups.set(outputDir, [agent]);
		} else {
			group.push(agent);
		}
	}
	return groups;
}

async function pathExists(path: string): Promise<boolean> {
	try {
		await process.getBuiltinModule("node:fs/promises").stat(path);
		return true;
	} catch (error) {
		if (!isErrnoException(error) || error.code !== "ENOENT") {
			throw error;
		}
		return false;
	}
}

/** Compares real paths, so a link that reaches the source through another link (`.agents/skills`) counts. */
async function isSamePath(a: string, b: string): Promise<boolean> {
	try {
		const { realpath } = process.getBuiltinModule("node:fs/promises");
		return (await realpath(a)) === (await realpath(b));
	} catch (error) {
		if (!isErrnoException(error) || error.code !== "ENOENT") {
			throw error;
		}
		return false;
	}
}

/** Two spellings of the same entry must not be linked to one another. */
async function isSharedEntry(outputDir: string, sharedDir: string): Promise<boolean> {
	const pathModule = process.getBuiltinModule("node:path");
	return (
		outputDir === sharedDir ||
		isSamePath(pathModule.dirname(outputDir), pathModule.dirname(sharedDir))
	);
}

type LinkInspection =
	| { readonly status: "absent" }
	| { readonly status: "conflict" }
	| {
			readonly status: "owned";
			readonly resolves: boolean;
			readonly correct: boolean;
	  };

async function inspectLink(
	outputDir: string,
	name: string,
	expectedSourceDir?: string,
	expectedTarget?: string,
): Promise<LinkInspection> {
	const { lstat, readlink, realpath } = process.getBuiltinModule("node:fs/promises");
	let entry;
	try {
		entry = await lstat(outputDir);
	} catch (error) {
		if (!isErrnoException(error) || error.code !== "ENOENT") {
			throw error;
		}
		return { status: "absent" };
	}
	if (!entry.isSymbolicLink()) {
		return { status: "conflict" };
	}

	const target = await readlink(outputDir);
	if (!isOwnedSkillLink(target, name)) {
		return { status: "conflict" };
	}
	const pathModule = process.getBuiltinModule("node:path");
	const resolvedTarget = pathModule.resolve(await realpath(pathModule.dirname(outputDir)), target);
	return {
		status: "owned",
		resolves: await pathExists(resolvedTarget),
		correct:
			(expectedTarget === undefined || resolvedTarget === pathModule.resolve(expectedTarget)) &&
			(expectedSourceDir === undefined || (await isSamePath(outputDir, expectedSourceDir))),
	};
}

async function createSkillLink(source: string, outputDir: string, scope: Scope): Promise<void> {
	const { mkdir, realpath, symlink } = process.getBuiltinModule("node:fs/promises");
	const parent = process.getBuiltinModule("node:path").dirname(outputDir);
	await mkdir(parent, { recursive: true });
	// A relative symlink is interpreted from the physical parent, even when the agent folder is a link.
	const target = skillLinkTarget(
		source,
		scope === "project" ? await realpath(parent) : parent,
		scope,
	);
	try {
		await symlink(target, outputDir, "dir");
	} catch (error) {
		const detail = error instanceof Error ? ` ${error.message}` : "";
		throw new Error(
			`Could not create skill symlink "${outputDir}" -> "${target}".${detail} If permission was denied, enable symlink permission for this environment and try again.`,
			{ cause: error },
		);
	}
}

/** A working link can still bypass the shared link or pin a version in the package store. */
async function linkEntry(opts: {
	outputDir: string;
	target: string;
	sourceDir: string;
	name: string;
	scope: Scope;
	force: InstallSkillOptions["force"];
	/** Absent for the shared link. */
	agent?: AgentTarget;
}): Promise<InstallStatus> {
	const { outputDir, sourceDir, name, scope, agent } = opts;
	const inspection = await inspectLink(outputDir, name, sourceDir, opts.target);
	const forced =
		opts.force === true ||
		(Array.isArray(opts.force) &&
			(opts.force as ReadonlyArray<string>).some(
				(path) => process.getBuiltinModule("node:path").resolve(path) === outputDir,
			));
	if (inspection.status === "conflict" && !forced) {
		throw new SkillConflictError(agent ? { agent, outputDir } : { outputDir });
	}
	if (inspection.status === "owned" && inspection.resolves && inspection.correct) {
		return "up-to-date";
	}
	if (inspection.status !== "absent") {
		if (removalReaches(outputDir, sourceDir)) {
			throw new Error(
				`Refusing to replace "${outputDir}": it overlaps the skill source "${sourceDir}" being installed.`,
			);
		}
		await process
			.getBuiltinModule("node:fs/promises")
			.rm(outputDir, { recursive: true, force: true });
	}
	await createSkillLink(opts.target, outputDir, scope);
	return inspection.status === "absent" ? "installed" : "repaired";
}

/**
 * Links one packaged skill source into the shared `.agents/skills` folder, then links the
 * requested agents' own folders to that shared link.
 */
export async function installSkill(options: InstallSkillOptions): Promise<InstallSkillResult> {
	const sourceDir = resolvePathLike(options.sourceDir);
	const source = readSkillFrontmatter(sourceDir);
	if (!isValidSkillName(source.name)) {
		throw new Error(`Skill source "${sourceDir}" declares invalid name "${source.name}".`);
	}
	if (!isOwnedSkillLink(sourceDir, source.name)) {
		throw new Error(
			`Skill source directory "${sourceDir}" must be named "skills/${source.name}" to support ownership-safe links.`,
		);
	}

	const scope = resolveEffectiveScope(options.scope ?? "global");
	const link = { sourceDir, name: source.name, scope, force: options.force };
	// Resolving every agent path first rejects an unavailable agent before anything is written.
	const groups = groupAgentsByOutputDir(
		options.agents ?? (await detectInstalledAgents()),
		scope,
		source.name,
	);
	const sharedDir = process.getBuiltinModule("node:path").join(sharedSkillsDir(scope), source.name);
	const shared = {
		outputDir: sharedDir,
		scope,
		status: await linkEntry({ ...link, outputDir: sharedDir, target: sourceDir }),
	};
	const results: Array<AgentResult> = [];

	for (const [outputDir, groupedAgents] of groups) {
		const status = (await isSharedEntry(outputDir, sharedDir))
			? shared.status
			: await linkEntry({ ...link, outputDir, target: sharedDir, agent: groupedAgents[0] });
		for (const agent of groupedAgents) {
			results.push({ agent, outputDir, scope, status });
		}
	}

	return { shared, agents: results };
}

/**
 * Unlinks only entries carrying the requested skill's ownership signature. Without `agents` it
 * also removes the shared link; with `agents` the shared link stays, since other agents read it.
 */
export async function uninstallSkill(
	options: UninstallSkillOptions,
): Promise<UninstallSkillResult> {
	const scope = resolveEffectiveScope(options.scope ?? "global");
	const agents = options.agents ?? getScopeAgents(scope);
	const keptDir =
		options.agents &&
		process.getBuiltinModule("node:path").join(sharedSkillsDir(scope), options.name);
	const results: UninstallSkillResult["agents"] = [];

	for (const [outputDir, groupedAgents] of groupAgentsByOutputDir(agents, scope, options.name)) {
		const removed =
			(!keptDir || !(await isSharedEntry(outputDir, keptDir))) &&
			(await inspectLink(outputDir, options.name)).status === "owned";
		if (removed) {
			await process.getBuiltinModule("node:fs/promises").unlink(outputDir);
		}
		for (const agent of groupedAgents) {
			results.push({ agent, outputDir, scope, status: removed ? "removed" : "not-found" });
		}
	}
	return { agents: results };
}

function linkStatus(inspection: LinkInspection): SkillLinkStatus {
	if (inspection.status !== "owned") {
		return inspection.status;
	}
	return inspection.resolves && inspection.correct ? "linked" : "dangling";
}

/** Reports ownership and health. Only ENOENT is missing; other filesystem errors reject. */
export async function getSkillStatus(options: SkillStatusOptions): Promise<SkillStatusResult> {
	return inspectSkillLinks(options, false);
}

/** Explicit install and repair also check the next hop, not just the final destination. */
export async function inspectSkillLinks(
	options: SkillStatusOptions,
	checkTarget: boolean,
): Promise<SkillStatusResult> {
	const scope = resolveEffectiveScope(options.scope ?? "global");
	const agents = options.agents ?? getScopeAgents(scope);
	const expectedSourceDir = resolvePathLike(options.sourceDir);
	const shared = process.getBuiltinModule("node:path").join(sharedSkillsDir(scope), options.name);
	const results: SkillStatusResult["agents"] = [];

	for (const [outputDir, groupedAgents] of groupAgentsByOutputDir(agents, scope, options.name)) {
		const target =
			checkTarget && (await isSharedEntry(outputDir, shared)) ? expectedSourceDir : shared;
		const inspection = await inspectLink(
			outputDir,
			options.name,
			expectedSourceDir,
			checkTarget ? target : undefined,
		);
		const status = linkStatus(inspection);
		for (const agent of groupedAgents) {
			results.push({ agent, outputDir, scope, status });
		}
	}
	return { agents: results };
}

/**
 * Status of the shared `.agents/skills/<name>` link alone; reads no agent folders.
 *
 * @internal
 */
export async function getSharedSkillStatus(
	options: Omit<SkillStatusOptions, "agents">,
): Promise<{ outputDir: string; scope: Scope; status: SkillLinkStatus }> {
	const scope = resolveEffectiveScope(options.scope ?? "global");
	const outputDir = process
		.getBuiltinModule("node:path")
		.join(sharedSkillsDir(scope), options.name);
	const sourceDir = resolvePathLike(options.sourceDir);
	const inspection = await inspectLink(outputDir, options.name, sourceDir, sourceDir);
	return { outputDir, scope, status: linkStatus(inspection) };
}
