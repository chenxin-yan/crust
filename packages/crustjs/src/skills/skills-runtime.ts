// @crustjs/prompts and @crustjs/progress load inside the `skills` command so other commands skip their import cost.
import { bold, createStyle, dim, yellow } from "@crustjs/style";

import { CrustError } from "../errors.ts";
import type { InvocationIO } from "../types.ts";
import {
	agentLabel,
	ALL_AGENTS,
	detectInstalledAgents,
	getScopeAgents,
	isAgentAvailable,
	readsSharedFolder,
} from "./agents.ts";
import type { AgentTarget, Scope } from "./agents.ts";
import { SkillConflictError } from "./errors.ts";
import {
	getSharedSkillStatus,
	groupAgentsByOutputDir,
	inspectSkillLinks,
	installSkill,
	uninstallSkill,
} from "./install.ts";
import { resolveEffectiveScope, sharedSkillsDir } from "./link.ts";
import { skillLinkRoot } from "./project-source.ts";
import { SkillSourceUnavailableError, loadPackagedSkills } from "./source.ts";
import type { PackagedSkill } from "./source.ts";
import type { SkillsOptions, SkillStatusResult } from "./types.ts";

const DEFAULT_SKILL_SCOPE = "global";
const SHARED_LABEL = "Shared";

export type SkillIO = Pick<InvocationIO, "stdout" | "stderr">;

type SkillStatusEntry = SkillStatusResult["agents"][number];
type SkillStatusMap = ReadonlyMap<AgentTarget, SkillStatusEntry>;

/** `--all` runs never prompt; they fall back to the default scope instead. */
async function resolveScope(
	rawScope: Scope | undefined,
	options: SkillsOptions,
	nonInteractive = false,
): Promise<Scope> {
	const scope = rawScope ?? options.defaultScope;
	if (scope) {
		return scope;
	}
	if (nonInteractive) {
		return DEFAULT_SKILL_SCOPE;
	}
	const { select } = await import("@crustjs/prompts");
	return select<Scope>({
		message: "Select scope",
		choices: [
			{ label: "Project", value: "project" },
			{ label: "Global", value: "global" },
		],
		default: DEFAULT_SKILL_SCOPE,
	});
}

function parseAgentFlag(values: ReadonlyArray<string>): Array<AgentTarget> {
	return [...new Set(values)].map((value) => {
		const agent = ALL_AGENTS.find((id) => id === value);
		if (agent) {
			return agent;
		}
		throw new CrustError(
			"PARSE",
			`Unknown agent "${value}" for --agent. Agent ids are listed at https://crustjs.com/docs/modules/skills#supported-agents.`,
			{ flag: "agent" },
		);
	});
}

/** Checks `--skill` values against the packaged skills. */
function checkSkillFlag(names: ReadonlyArray<string>): ReadonlyArray<string> {
	const skills = loadPackagedSkills().map((packagedSkill) => packagedSkill.name);
	const unknown = names.find((name) => !skills.includes(name));
	if (unknown !== undefined) {
		throw new CrustError(
			"PARSE",
			`Unknown skill "${unknown}" for --skill. Packaged skills: ${skills.join(", ")}.`,
			{ flag: "skill" },
		);
	}
	return names;
}

/** Write a warning to `io.stderr`, yellow when that stream is a terminal. */
function warn(io: SkillIO, message: string): void {
	io.stderr(createStyle({ output: io.stderr })(yellow)(message));
}

function conflictWarning(name: string, outputDir: string): string {
	return `Skill conflict [${name}]: "${outputDir}" is not owned by this skill. Skipping link repair.`;
}

/** One label per link folder: the shared folder reads "Shared", others name their agents. */
function linkLabels(
	entries: ReadonlyArray<{ agent?: AgentTarget; outputDir: string }>,
	scope: Scope,
) {
	return [...Map.groupBy(entries, (entry) => entry.outputDir)].map(([outputDir, group]) => ({
		outputDir,
		label:
			process.getBuiltinModule("node:path").dirname(outputDir) === sharedSkillsDir(scope)
				? SHARED_LABEL
				: group.flatMap((entry) => (entry.agent ? [agentLabel(entry.agent)] : [])).join(", "),
	}));
}

/** The `repair` command: re-points the shared link and every owned agent link that is not linked. */
async function repairInstalledSkill(
	packagedSkill: PackagedSkill,
	scope: Scope,
	io: SkillIO,
): Promise<void> {
	const status = await inspectSkillLinks({ ...packagedSkill, scope }, true);
	const conflicts = new Set(
		status.agents.filter((entry) => entry.status === "conflict").map((entry) => entry.outputDir),
	);
	for (const outputDir of conflicts) {
		warn(io, conflictWarning(packagedSkill.name, outputDir));
	}
	const dangling = status.agents.filter((entry) => entry.status === "dangling");
	if (dangling.length === 0) {
		io.stdout(dim(`No repairs needed [${packagedSkill.name}] (${scope}).`));
		return;
	}
	// Agent links point at the shared link, so they cannot be repaired past a conflict there.
	const sharedDir = process
		.getBuiltinModule("node:path")
		.join(sharedSkillsDir(scope), packagedSkill.name);
	if (conflicts.has(sharedDir)) {
		return;
	}

	try {
		const result = await installSkill({
			sourceDir: packagedSkill.sourceDir,
			agents: dangling.map((entry) => entry.agent),
			scope,
		});
		const changed = [result.shared, ...result.agents].filter(
			(entry) => entry.status !== "up-to-date",
		);
		const labels = linkLabels(changed, scope).map((entry) => entry.label);
		if (labels.length > 0) {
			io.stdout(
				`\n${bold(`Repaired "${packagedSkill.name}" for ${labels.join(", ")} (${scope})`)}`,
			);
		}
	} catch (error) {
		// The entry may change hands between the status check and install (TOCTOU).
		if (!(error instanceof SkillConflictError)) {
			throw error;
		}
		warn(io, conflictWarning(packagedSkill.name, error.details.outputDir));
	}
}

/**
 * Before ordinary commands: re-links our shared link only when its target is gone, silently.
 * Which installed copy should own a working link cannot be told reliably, so a link to another
 * live copy, like a conflict at the shared path, is left to `skills repair`. Agent links point at
 * the shared link, which does not move, so they are not inspected.
 */
async function repairBrokenSharedLink(packagedSkill: PackagedSkill, scope: Scope): Promise<void> {
	const shared = await getSharedSkillStatus({
		name: packagedSkill.name,
		sourceDir: packagedSkill.sourceDir,
		scope,
	});
	if (
		shared.status !== "dangling" ||
		process.getBuiltinModule("node:fs").existsSync(shared.outputDir)
	) {
		return;
	}
	const sourceDir = process
		.getBuiltinModule("node:path")
		.join(skillLinkRoot(scope), packagedSkill.name);
	await installSkill({ sourceDir, agents: [], scope });
}

export async function autoRepairBrokenSharedLinks(
	scopes: ReadonlyArray<Scope>,
	io: SkillIO,
): Promise<void> {
	let skills: ReadonlyArray<PackagedSkill>;
	try {
		skills = loadPackagedSkills();
	} catch (error) {
		// A missing or invalid packaged asset must not prevent unrelated CLI commands
		// from running; the explicit skill commands surface the same failure loudly.
		if (!(error instanceof SkillSourceUnavailableError)) {
			warn(
				io,
				`Skipping skill link repair: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		return;
	}
	for (const packagedSkill of skills) {
		for (const scope of scopes) {
			try {
				await repairBrokenSharedLink(packagedSkill, scope);
			} catch (error) {
				// A failed repair (including a conflict that appeared since the check) must not abort the user's
				// unrelated command; the explicit skill commands surface them loudly.
				warn(
					io,
					`Skipping skill link repair [${packagedSkill.name}]: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
	}
}

function installedAgents(statusMap: SkillStatusMap): Array<AgentTarget> {
	return [...statusMap.values()].flatMap((entry) =>
		entry.status === "linked" || entry.status === "dangling" ? [entry.agent] : [],
	);
}

async function loadStatuses(
	scope: Scope,
	install = false,
): Promise<Map<PackagedSkill, SkillStatusMap>> {
	const statuses = new Map<PackagedSkill, SkillStatusMap>();
	for (const packagedSkill of loadPackagedSkills(install ? skillLinkRoot(scope) : undefined)) {
		const status = await inspectSkillLinks({ ...packagedSkill, scope }, install);
		statuses.set(packagedSkill, new Map(status.agents.map((entry) => [entry.agent, entry])));
	}
	return statuses;
}

async function selectSkills(
	message: string,
	skills: ReadonlyArray<PackagedSkill>,
	defaults?: ReadonlyArray<PackagedSkill>,
): Promise<Array<PackagedSkill>> {
	const { multiselect } = await import("@crustjs/prompts");
	const names = await multiselect({
		message,
		choices: skills.map((packagedSkill) => ({
			label: packagedSkill.name,
			value: packagedSkill.name,
			hint: packagedSkill.description,
		})),
		default: defaults?.map((packagedSkill) => packagedSkill.name),
		required: false,
	});
	return skills.filter((packagedSkill) => names.includes(packagedSkill.name));
}

function reportAgentDirs(
	io: SkillIO,
	entries: ReadonlyArray<{ agent?: AgentTarget; outputDir: string }>,
	scope: Scope,
): void {
	// Agents sharing one directory report as one line.
	for (const { outputDir, label } of linkLabels(entries, scope)) {
		io.stdout(dim(`  ${label} → ${outputDir}`));
	}
}

async function installSkills(opts: {
	scope: Scope;
	installAll: boolean;
	/** From `--agent`: skips the agent prompt and conflict confirmations. */
	agents?: ReadonlyArray<AgentTarget> | undefined;
	/** From `--skill`: skips the skill prompt. */
	skills?: ReadonlyArray<string> | undefined;
	io: SkillIO;
}): Promise<void> {
	const { installAll, io } = opts;
	const effectiveScope = resolveEffectiveScope(opts.scope);
	const unavailable = opts.agents?.find((agent) => !isAgentAvailable(agent, effectiveScope));
	if (unavailable) {
		throw new CrustError(
			"PARSE",
			`Agent "${unavailable}" (${agentLabel(unavailable)}) has no global skills directory; use --scope project.`,
			{ flag: "agent" },
		);
	}
	let statuses = [...(await loadStatuses(effectiveScope, true))];
	if (statuses.length === 0) {
		return;
	}
	const namedSkills = opts.skills;
	if (namedSkills) {
		statuses = statuses.filter(([packagedSkill]) => namedSkills.includes(packagedSkill.name));
	} else if (!installAll && statuses.length > 1) {
		const skills = statuses.map(([packagedSkill]) => packagedSkill);
		const installedSkills = statuses.flatMap(([packagedSkill, statusMap]) =>
			installedAgents(statusMap).length > 0 ? [packagedSkill] : [],
		);
		const chosen = await selectSkills(
			"Select skills to install",
			skills,
			installedSkills.length > 0 ? installedSkills : skills,
		);
		statuses = statuses.filter(([packagedSkill]) => chosen.includes(packagedSkill));
		if (statuses.length === 0) {
			io.stdout(dim("No skills selected."));
			return;
		}
	}

	let selected: Array<AgentTarget>;
	if (opts.agents) {
		selected = [...opts.agents];
	} else {
		const detected = new Set(await detectInstalledAgents());
		const installed = new Set(statuses.flatMap(([, statusMap]) => installedAgents(statusMap)));
		// Agents reading the shared folder need no link of their own.
		const candidates = getScopeAgents(effectiveScope).filter(
			(agent) =>
				!readsSharedFolder(agent, effectiveScope) && (detected.has(agent) || installed.has(agent)),
		);
		if (installAll || candidates.length === 0) {
			selected = candidates;
		} else {
			// Every skill links into the same per-agent skills root; hint that root.
			const rootHint = (agent: AgentTarget) => {
				const outputDir = statuses[0]?.[1].get(agent)?.outputDir;
				return outputDir
					? process.getBuiltinModule("node:path").dirname(outputDir)
					: "path unavailable";
			};
			const { multiselect } = await import("@crustjs/prompts");
			selected = await multiselect({
				message: "Select agents to link (the shared .agents/skills folder is always linked)",
				choices: candidates.map((agent) => ({
					label: agentLabel(agent),
					value: agent,
					hint: rootHint(agent),
				})),
				default: candidates.filter((agent) => installed.has(agent)),
				required: false,
			});
		}
	}

	const nonInteractive = installAll || opts.agents !== undefined;
	// A later overwrite question must not leave an unattended install half finished.
	if (
		!nonInteractive &&
		statuses.some(([, statusMap]) =>
			[...statusMap.values()].some(
				({ agent, status }) =>
					status === "conflict" &&
					(readsSharedFolder(agent, effectiveScope) || selected.includes(agent)),
			),
		)
	) {
		const { canPrompt, NonInteractiveError } = await import("@crustjs/prompts");
		if (!canPrompt()) {
			throw new NonInteractiveError();
		}
	}

	for (const [packagedSkill, statusMap] of statuses) {
		await installSelectedAgents({
			packagedSkill,
			statusMap,
			selected,
			scope: effectiveScope,
			nonInteractive,
			io,
		});
	}
}

/**
 * Additive only: links the shared folder, then the selected agents' own folders to it;
 * unselected links are left untouched. Without the shared link no agent link is made.
 */
async function installSelectedAgents(opts: {
	packagedSkill: PackagedSkill;
	statusMap: SkillStatusMap;
	selected: ReadonlyArray<AgentTarget>;
	scope: Scope;
	/** Skip conflicts with a warning instead of asking to overwrite. */
	nonInteractive: boolean;
	io: SkillIO;
}): Promise<void> {
	const { packagedSkill, statusMap, selected, scope, nonInteractive, io } = opts;
	const toInstall = selected.filter(
		(agent) => !readsSharedFolder(agent, scope) && statusMap.get(agent)?.status !== "linked",
	);
	const shared = await getSharedSkillStatus({
		name: packagedSkill.name,
		sourceDir: packagedSkill.sourceDir,
		scope,
	});
	if (shared.status === "linked" && toInstall.length === 0) {
		io.stdout(dim(`No changes [${packagedSkill.name}].`));
		return;
	}

	const [{ spinner }, { confirm }] = await Promise.all([
		import("@crustjs/progress"),
		import("@crustjs/prompts"),
	]);
	// Each approval covers only the path it named; a conflict at another path is asked about separately.
	const install = async (agents: Array<AgentTarget>, label: string) => {
		const approved: Array<string> = [];
		for (;;) {
			try {
				return await spinner({
					message: `Installing skill [${packagedSkill.name}]...`,
					task: () =>
						installSkill({ sourceDir: packagedSkill.sourceDir, agents, scope, force: approved }),
				});
			} catch (error) {
				if (!(error instanceof SkillConflictError)) {
					throw error;
				}
				const skipped = `Skipped ${error.details.agent ? label : SHARED_LABEL} [${packagedSkill.name}]: directory is not owned by this skill.`;
				if (nonInteractive) {
					warn(io, skipped);
					return undefined;
				}
				const overwrite = await confirm({
					message: `"${error.details.outputDir}" is not owned by "${packagedSkill.name}". Overwrite?`,
					default: false,
				});
				if (!overwrite) {
					io.stdout(dim(skipped));
					return undefined;
				}
				approved.push(error.details.outputDir);
			}
		}
	};

	const sharedResult = await install([], SHARED_LABEL);
	if (!sharedResult) {
		return;
	}
	const linked: Array<{ agent?: AgentTarget; outputDir: string }> =
		sharedResult.shared.status === "up-to-date" ? [] : [sharedResult.shared];
	for (const agents of groupAgentsByOutputDir(toInstall, scope, packagedSkill.name).values()) {
		const result = await install(agents, agents.map((agent) => agentLabel(agent)).join(", "));
		if (result) {
			linked.push(...result.agents);
		}
	}
	if (linked.length > 0) {
		io.stdout(`\n${bold(`Installed "${packagedSkill.name}"`)}`);
		reportAgentDirs(io, linked, scope);
	}
}

async function uninstallSkills(opts: {
	scope: Scope;
	removeAll: boolean;
	/** From `--skill`: skips the skill prompt. */
	skills?: ReadonlyArray<string> | undefined;
	io: SkillIO;
}): Promise<void> {
	const { removeAll, skills: namedSkills, io } = opts;
	const effectiveScope = resolveEffectiveScope(opts.scope);
	const statuses = await loadStatuses(effectiveScope);
	const installedSkills = [...statuses].flatMap(([packagedSkill, statusMap]) =>
		installedAgents(statusMap).length > 0 &&
		(namedSkills === undefined || namedSkills.includes(packagedSkill.name))
			? [packagedSkill]
			: [],
	);
	if (installedSkills.length === 0) {
		io.stdout(dim(`No installed skills (${effectiveScope}).`));
		return;
	}
	const skills =
		removeAll || namedSkills
			? installedSkills
			: await selectSkills("Select skills to uninstall", installedSkills);
	if (skills.length === 0) {
		io.stdout(dim("No skills selected."));
		return;
	}
	const { spinner } = await import("@crustjs/progress");
	for (const packagedSkill of skills) {
		const result = await spinner({
			message: `Removing skill [${packagedSkill.name}]...`,
			task: () => uninstallSkill({ name: packagedSkill.name, scope: effectiveScope }),
		});
		const removed = result.agents.filter((entry) => entry.status === "removed");
		if (removed.length === 0) {
			continue;
		}
		io.stdout(`\n${bold(`Removed "${packagedSkill.name}"`)}`);
		reportAgentDirs(io, removed, effectiveScope);
	}
}

export async function runSkillsInstall(
	flags: {
		readonly scope?: Scope | undefined;
		readonly all?: boolean | undefined;
		readonly agent?: ReadonlyArray<string> | undefined;
		readonly skill?: ReadonlyArray<string> | undefined;
	},
	options: SkillsOptions,
	io: SkillIO,
): Promise<void> {
	const { all: installAll = false, agent: agentFlag, skill: skillFlag } = flags;
	if (installAll && (agentFlag || skillFlag)) {
		throw new CrustError("PARSE", "--all cannot be combined with --agent or --skill.", {
			flag: "all",
		});
	}
	const agents = agentFlag && parseAgentFlag(agentFlag);
	const skills = skillFlag && checkSkillFlag(skillFlag);
	const scope = await resolveScope(flags.scope, options, installAll);
	await installSkills({ scope, installAll, agents, skills, io });
}

export async function runSkillsUninstall(
	flags: {
		readonly scope?: Scope | undefined;
		readonly all?: boolean | undefined;
		readonly skill?: ReadonlyArray<string> | undefined;
	},
	options: SkillsOptions,
	io: SkillIO,
): Promise<void> {
	const { all: removeAll = false, skill: skillFlag } = flags;
	if (removeAll && skillFlag) {
		throw new CrustError("PARSE", "--all cannot be combined with --skill.", {
			flag: "all",
		});
	}
	const skills = skillFlag && checkSkillFlag(skillFlag);
	const scope = await resolveScope(flags.scope, options, removeAll);
	await uninstallSkills({ scope, removeAll, skills, io });
}

export async function runSkillsRepair(
	flags: { readonly scope?: Scope | undefined },
	options: SkillsOptions,
	io: SkillIO,
): Promise<void> {
	const scope = resolveEffectiveScope(await resolveScope(flags.scope, options));
	for (const packagedSkill of loadPackagedSkills(skillLinkRoot(scope))) {
		await repairInstalledSkill(packagedSkill, scope, io);
	}
}
