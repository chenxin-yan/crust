import { BUILD_OUT_DIR_ENV, artifactPath, isSourceRun } from "@crustjs/utils/artifacts";
import { isWithin, resolvePathLike } from "@crustjs/utils/path";

import { defineExtension } from "../api/extension.ts";
import type {
	Extension,
	ExtensionFactory,
	ExtensionSectionContribution,
} from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type { AnyCommandDefinition, CommandDefinition } from "../command/crust.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import type { CommandShape } from "../command/typed-run.ts";
import type { NoKeys } from "../types.ts";
import type { Scope } from "./agents.ts";
import { SKILL_MD } from "./bundle.ts";
import { SKILLS } from "./id.ts";
import { resolveEffectiveScope, sharedSkillsDir } from "./link.ts";
import { buildSkillFiles, withResolvedExtras } from "./skill-files.ts";
import {
	SKILLS_ARTIFACT,
	SkillSourceUnavailableError,
	loadPackagedSkills,
	packagedSkillEntries,
	readSkillFrontmatter,
} from "./source.ts";
import type { PackagedSkill } from "./source.ts";
import type { SkillsOptions } from "./types.ts";

const DEFAULT_SKILL_COMMAND_NAME = "skills";
const SKILLS_SECTION_TITLE = "Agent skills";

/**
 * Whether some packaged skill's shared link is a link whose target is gone, the only state
 * auto-repair acts on. It lists the packaged directory's names and reads no `SKILL.md`, so
 * ordinary commands with healthy or absent links stay cheap and synchronous without loading
 * the skills runtime. Unexpected read failures go through the full check for reporting.
 */
function hasBrokenSharedLink(scopes: ReadonlyArray<Scope>): boolean {
	const { existsSync, lstatSync } = process.getBuiltinModule("node:fs");
	const pathModule = process.getBuiltinModule("node:path");
	try {
		const names = packagedSkillEntries(artifactPath(SKILLS_ARTIFACT)).flatMap((entry) =>
			entry.isDirectory() ? [entry.name] : [],
		);
		return scopes.some((scope) =>
			names.some((name) => {
				const link = pathModule.join(sharedSkillsDir(scope), name);
				return (
					lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() === true && !existsSync(link)
				);
			}),
		);
	} catch (error) {
		return !(error instanceof SkillSourceUnavailableError);
	}
}

/** A skill for the docs section; {@link plannedSkills} leaves out `sourceDir`. */
type DocumentedSkill = Pick<PackagedSkill, "name" | "description"> & {
	readonly sourceDir?: string;
};

function formatSkillDocumentation(
	commandName: string,
	appName: string,
	load: () => ReadonlyArray<DocumentedSkill>,
): string {
	try {
		return load()
			.map((packagedSkill) => {
				if (packagedSkill.sourceDir === undefined) {
					return `${packagedSkill.name} — ${packagedSkill.description}`;
				}
				// Relativizing across unrelated roots yields ../ chains that still spell
				// out the absolute path; keep the absolute form when outside the cwd.
				const sourcePath = isWithin(process.cwd(), packagedSkill.sourceDir)
					? process
							.getBuiltinModule("node:path")
							.relative(process.cwd(), packagedSkill.sourceDir) || "."
					: packagedSkill.sourceDir;
				return `${packagedSkill.name} — ${packagedSkill.description}\n  Source: ${sourcePath}`;
			})
			.join("\n\n");
	} catch (error) {
		// A missing or invalid packaged asset degrades the advertisement instead of
		// failing help, matching the auto-update hook's recovery behavior.
		if (error instanceof SkillSourceUnavailableError) {
			return `${error.message} Then run \`${appName} ${commandName} install\` to link packaged skills into an agent directory.`;
		}
		// No warn here: the explicit skill commands fail loudly.
		return `Packaged skills could not be read. Run \`${appName} ${commandName} install\` for details.`;
	}
}

/**
 * The skills {@link buildSkillFiles} writes, read from the options and the authored `SKILL.md` files
 * instead of the build output, so the docs section is the same whatever the build hooks' order.
 * Without a source path: the build's output directory is temporary and absent where the CLI is
 * installed, so it must not reach a man page or any other build artifact.
 */
function plannedSkills(
	options: SkillsOptions,
	snapshot: CommandSnapshot,
): ReadonlyArray<DocumentedSkill> {
	const { realpathSync, statSync } = process.getBuiltinModule("node:fs");
	const pathModule = process.getBuiltinModule("node:path");
	const skills = new Map<string, string>();
	for (const extra of options.extras ?? []) {
		const dir = resolvePathLike(extra);
		// The bundle's rule for an authored file, before the file is read: a regular file inside
		// the skill. A link out of it is not followed, and a pipe cannot stall the build.
		const entry = realpathSync(pathModule.join(dir, SKILL_MD));
		if (!isWithin(realpathSync(dir), entry) || !statSync(entry).isFile()) {
			throw new Error(
				`"${pathModule.join(dir, SKILL_MD)}" is not a file inside its skill directory.`,
			);
		}
		const { name, description } = readSkillFrontmatter(dir);
		skills.set(name, description);
	}
	const generated = options.name ?? snapshot.meta.name;
	if (options.generated !== false && !skills.has(generated)) {
		skills.set(generated, options.description ?? snapshot.meta.description ?? "");
	}
	return [...skills]
		.map(([name, description]) => ({ name, description }))
		.toSorted((a, b) => a.name.localeCompare(b.name));
}

type SkillScopeFlag = {
	readonly type: "string";
	readonly choices: readonly ["project", "global"];
	readonly description: typeof SCOPE_FLAG_DESCRIPTION;
};
type SkillAllFlag<Description extends string> = {
	readonly type: "boolean";
	readonly description: Description;
};
type SkillRepeatableFlag<Description extends string> = {
	readonly type: "string";
	readonly multiple: true;
	readonly description: Description;
};
type SkillNameFlag = SkillRepeatableFlag<typeof SKILL_FLAG_DESCRIPTION>;
type SkillInstallFlags = {
	readonly scope: SkillScopeFlag;
	readonly all: SkillAllFlag<typeof INSTALL_ALL_DESCRIPTION>;
	readonly agent: SkillRepeatableFlag<typeof AGENT_FLAG_DESCRIPTION>;
	readonly skill: SkillNameFlag;
};

/**
 * The contributed skill management command, spelled out because the exported
 * factory needs a declared type: a closed name keeps the host's command tree
 * precise after `.extend()`.
 */
type SkillCommandDefinition<Command extends string = typeof DEFAULT_SKILL_COMMAND_NAME> =
	CommandDefinition<
		Command,
		readonly [],
		CommandShape<
			[],
			NoKeys,
			{
				install: CommandShape<[], SkillInstallFlags, NoKeys, void, NoKeys>;
				uninstall: CommandShape<
					[],
					{
						readonly scope: SkillScopeFlag;
						readonly all: SkillAllFlag<typeof UNINSTALL_ALL_DESCRIPTION>;
						readonly skill: SkillNameFlag;
					},
					NoKeys,
					void,
					NoKeys
				>;
				repair: CommandShape<[], { readonly scope: SkillScopeFlag }, NoKeys, void, NoKeys>;
			},
			void,
			NoKeys
		>
	>;

// A non-literal name cannot be keyed statically, so it keeps the open command namespace.
type SkillCommands<Command extends string> = string extends Command
	? ReadonlyArray<AnyCommandDefinition>
	: readonly [SkillCommandDefinition<Command>];

/**
 * The `skills()` factory's signature: a `commandName` that is always present flows into the host's
 * command tree, an absent one is `skills`, and a possibly absent one stays open.
 */
export interface SkillsExtension {
	<const Command extends string>(
		options: SkillsOptions & { commandName: Command },
	): Extension<NoKeys, [], NoKeys, SkillCommands<Command>>;
	(
		options?: SkillsOptions & { commandName?: undefined },
	): Extension<NoKeys, [], NoKeys, readonly [SkillCommandDefinition]>;
	// Omitted `Commands` is the open command namespace.
	(options?: SkillsOptions): Extension<NoKeys, [], NoKeys>;
	readonly id: string;
}

const skillFactory: ExtensionFactory<
	[options?: SkillsOptions],
	NoKeys,
	[],
	NoKeys,
	readonly [SkillCommandDefinition<string>]
> = /* @__PURE__ */ (() =>
	defineExtension(SKILLS).factory((extension, options = {}) => {
		const commandName = options.commandName ?? DEFAULT_SKILL_COMMAND_NAME;
		const authored = typeof __CRUST_BUILT__ !== "undefined" ? options : withResolvedExtras(options);
		const runtime = extension.add(buildSkillCommand(commandName, options)).preRun((context) => {
			if (context.commandPath[1] === commandName || options.autoUpdate === false) {
				return undefined;
			}
			// Only an installed CLI repairs its links. From source, the packaged directory is a
			// checkout's last build, and repairing would move every link away from the installed
			// CLI, which then moves them back on its next run.
			if (isSourceRun()) {
				return undefined;
			}
			const configuredScopes: Array<Scope> = options.defaultScope
				? [options.defaultScope]
				: ["project", "global"];
			const scopes = [...new Set(configuredScopes.map(resolveEffectiveScope))];
			if (!hasBrokenSharedLink(scopes)) {
				return undefined;
			}
			return import("./skills-runtime.ts").then(({ autoRepairBrokenSharedLinks }) =>
				autoRepairBrokenSharedLinks(scopes, context),
			);
		});
		// Skills are loaded when a snapshot is prepared, not at construction, so
		// help and man pages reflect the packaged directory as it exists at render time.
		const section = (
			appName: string,
			load: () => ReadonlyArray<DocumentedSkill>,
		): ReadonlyArray<ExtensionSectionContribution> => [
			{
				command: [],
				title: SKILLS_SECTION_TITLE,
				body: formatSkillDocumentation(commandName, appName, load),
				except: [extension],
			},
		];
		// `crust build` runs build hooks from source; the `typeof` test lets a Crust-built
		// bundle fold this and drop the skill renderer.
		return typeof __CRUST_BUILT__ !== "undefined"
			? runtime.sections((snapshot) => section(snapshot.meta.name, loadPackagedSkills))
			: runtime
					// `crust build` prepares the snapshot before this hook writes the skills.
					.sections((snapshot) =>
						section(snapshot.meta.name, () =>
							process.env[BUILD_OUT_DIR_ENV]
								? plannedSkills(authored, snapshot)
								: loadPackagedSkills(),
						),
					)
					.build((context) => buildSkillFiles(authored, context));
	}))();

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory names its command `options.commandName ?? "skills"`, as the literal and default overloads state; the dynamic-name overload leaves the commands open.
const skillsExtension = skillFactory as SkillsExtension;
// Exported under its public name without a module binding, which local `skills` lists would shadow.
export { skillsExtension as skills };

const SCOPE_FLAG_DESCRIPTION = "Skill scope (project or global)";
const INSTALL_ALL_DESCRIPTION =
	"Install for every detected agent and every agent already holding a packaged skill, non-interactively";
const UNINSTALL_ALL_DESCRIPTION = "Uninstall every installed skill non-interactively";
const AGENT_FLAG_DESCRIPTION =
	"Agent to link besides the shared .agents/skills folder, repeatable; ids are listed at https://crustjs.com/docs/modules/skills#supported-agents";
const SKILL_FLAG_DESCRIPTION = "Packaged skill name, repeatable";

const SCOPE = {
	type: "string",
	choices: ["project", "global"],
	description: SCOPE_FLAG_DESCRIPTION,
} as const;
const SKILL = { type: "string", multiple: true, description: SKILL_FLAG_DESCRIPTION } as const;

function buildSkillCommand(commandName: string, options: SkillsOptions) {
	return defineCommand(
		commandName,
		{ description: "Manage agent skill installations" },
		(command) =>
			command
				.add(
					defineCommand(
						"install",
						{
							description:
								"Link packaged skills into agent directories; never removes existing links",
						},
						(sub) =>
							sub
								.flags({
									scope: SCOPE,
									all: { type: "boolean", description: INSTALL_ALL_DESCRIPTION },
									agent: { type: "string", multiple: true, description: AGENT_FLAG_DESCRIPTION },
									skill: SKILL,
								})
								.action(async (context) => {
									const { runSkillsInstall } = await import("./skills-runtime.ts");
									await runSkillsInstall(context.flags, options, context);
								}),
					),
				)
				.add(
					defineCommand("uninstall", { description: "Remove installed skill links" }, (sub) =>
						sub
							.flags({
								scope: SCOPE,
								all: { type: "boolean", description: UNINSTALL_ALL_DESCRIPTION },
								skill: SKILL,
							})
							.action(async (context) => {
								const { runSkillsUninstall } = await import("./skills-runtime.ts");
								await runSkillsUninstall(context.flags, options, context);
							}),
					),
				)
				.add(
					defineCommand("repair", { description: "Repair installed skill links" }, (sub) =>
						sub.flags({ scope: SCOPE }).action(async (context) => {
							const { runSkillsRepair } = await import("./skills-runtime.ts");
							await runSkillsRepair(context.flags, options, context);
						}),
					),
				),
	);
}
