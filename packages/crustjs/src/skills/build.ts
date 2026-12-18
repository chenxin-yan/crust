import { isWithin, removalReaches, resolvePathLike, resolvesThrough } from "@crustjs/utils/path";

import type { AnyCrust } from "../command/crust.ts";
import { snapshot as snapshotApp } from "../command/invocation.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import { loadBundleFiles, requireSkillFrontmatter } from "./bundle.ts";
import { SkillSourceConflictError } from "./errors.ts";
import { renderSkill } from "./render.ts";
import { isValidSkillName } from "./skill-name.ts";
import type { RenderedFile, SkillMeta } from "./types.ts";

/** Options for rendering a skill source. */
export interface WriteSkillsOptions {
	/** Application whose command tree is rendered into a generated skill. Omit to write only `extras`. */
	readonly app?: AnyCrust | undefined;
	/** `skills` directory that receives one subdirectory per skill. A relative path resolves against the working directory. */
	readonly outDir: string;
	/** Version recorded in the generated skill's SKILL.md metadata. Omitted when absent. */
	readonly version?: string | undefined;
	/** Generated skill name. Defaults to the root command name. */
	readonly name?: string | undefined;
	/** Generated skill description. Defaults to the root command description. */
	readonly description?: string | undefined;
	/** Hand-authored skill directories included alongside the generated skill. A relative path resolves against the working directory. */
	readonly extras?: ReadonlyArray<string | URL> | undefined;
}

/**
 * Renders generated and authored skills into a package-ready skill source.
 */
export async function writeSkills({
	app,
	...options
}: WriteSkillsOptions): Promise<ReadonlyArray<string>> {
	return await writeSkillSource(app ? await snapshotApp(app) : undefined, options);
}

/** Renders skills from a Command Snapshot prepared in this or another process. */
export async function writeSkillsFromSnapshot(
	snapshot: CommandSnapshot,
	options: Omit<WriteSkillsOptions, "app">,
): Promise<ReadonlyArray<string>> {
	return await writeSkillSource(snapshot, options);
}

async function writeSkillSource(
	snapshot: CommandSnapshot | undefined,
	options: Omit<WriteSkillsOptions, "app">,
): Promise<ReadonlyArray<string>> {
	const pathModule = process.getBuiltinModule("node:path");
	const outDir = pathModule.resolve(options.outDir);
	if (pathModule.basename(outDir) !== "skills") {
		throw new Error(`Skill source outDir "${outDir}" must be named "skills".`);
	}
	const extras = (options.extras ?? []).map((sourceDir) => resolvePathLike(sourceDir));
	const overlap = (extra: string) =>
		new Error(
			`Extra skill directory "${extra}" and outDir "${outDir}" overlap, and outDir is replaced on every build. Keep authored skills outside the build output.`,
		);
	// outDir is replaced wholesale below: an extra inside it would be destroyed, and one around
	// it would read the previous output as authored files.
	const nested = extras.find((extra) => isWithin(outDir, extra));
	if (nested !== undefined) {
		throw overlap(nested);
	}
	// Reading the extras first reports one that cannot be read in renderSkills' words.
	const files = await renderSkills(snapshot, options);
	for (const extra of extras) {
		if (removalReaches(outDir, extra)) {
			throw overlap(extra);
		}
	}
	const cwd = pathModule.resolve(".");
	// outDir is replaced wholesale below; refuse targets that would delete the caller's project.
	if (
		outDir === pathModule.dirname(outDir) ||
		isWithin(outDir, cwd) ||
		resolvesThrough(cwd, outDir)
	) {
		throw new Error(
			`Refusing to replace "${outDir}": outDir must be a dedicated directory, not the filesystem root, the working directory, or an ancestor of it.`,
		);
	}
	// Replacing the tree (rather than writing into it) means a stale symlink at
	// `skills/<name>` is unlinked, not followed into whatever it points at.
	const { mkdir, rm, writeFile } = process.getBuiltinModule("node:fs/promises");
	await rm(outDir, { recursive: true, force: true });
	for (const file of files) {
		const filePath = pathModule.join(outDir, file.path);
		await mkdir(pathModule.dirname(filePath), { recursive: true });
		await writeFile(filePath, file.content);
	}
	return files.map((file) => file.path);
}

/**
 * Renders generated and authored skills as `<skill>/<file>` paths relative to a
 * `skills` directory, without writing them.
 */
export async function renderSkills(
	snapshot: CommandSnapshot | undefined,
	options: Omit<WriteSkillsOptions, "app" | "outDir">,
): Promise<ReadonlyArray<RenderedFile>> {
	if (snapshot === undefined && (options.extras?.length ?? 0) === 0) {
		throw new Error("Nothing to write: provide an app or at least one extra skill directory.");
	}

	const skills = new Map<string, ReadonlyArray<RenderedFile>>();

	for (const sourceDir of options.extras ?? []) {
		const bundle = await loadBundleFiles(sourceDir);
		validateSkillName(bundle.frontmatter.name);
		if (skills.has(bundle.frontmatter.name)) {
			throw new SkillSourceConflictError(bundle.frontmatter.name);
		}
		skills.set(bundle.frontmatter.name, bundle.files);
	}

	if (snapshot) {
		const generatedMeta: SkillMeta = {
			name: options.name ?? snapshot.meta.name,
			description: options.description ?? snapshot.meta.description ?? "",
			version: options.version,
		};
		// An authored skill may intentionally replace the same-named generated command skill;
		// a replaced skill is neither validated nor rendered.
		if (!skills.has(generatedMeta.name)) {
			validateSkillName(generatedMeta.name);
			requireSkillFrontmatter(generatedMeta, `Skill "${generatedMeta.name}"`);
			skills.set(generatedMeta.name, renderSkill(snapshot, generatedMeta));
		}
	}

	const pathModule = process.getBuiltinModule("node:path");
	return [...skills].flatMap(([name, files]) =>
		files.map((file) => ({ path: pathModule.join(name, file.path), content: file.content })),
	);
}

function validateSkillName(name: string): void {
	if (!isValidSkillName(name)) {
		throw new Error(
			`Invalid skill name "${name}": must be 1–64 lowercase alphanumeric characters and hyphens, no leading/trailing/consecutive hyphens.`,
		);
	}
}
