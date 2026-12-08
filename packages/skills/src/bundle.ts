// ────────────────────────────────────────────────────────────────────────────
// Authored bundle loading for package skill-source builds
// ────────────────────────────────────────────────────────────────────────────

import { isWithin, resolvePathLike } from "@crustjs/utils/path";

import type { RenderedFile } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────────────────────────────────────

/** Filename of the entrypoint markdown file required at the bundle root. */
export const SKILL_MD = "SKILL.md";

// ────────────────────────────────────────────────────────────────────────────
// Internal — frontmatter probe
// ────────────────────────────────────────────────────────────────────────────

/** Top-level scalar fields the skill-source build needs. */
interface BundleFrontmatter {
	name: string | null;
	description: string | null;
}

interface RequiredSkillFrontmatter {
	readonly name: string;
	readonly description: string;
}

/**
 * Parses one single-line YAML scalar: double-quoted, single-quoted, or plain
 * (trailing ` # comment` stripped per YAML's whitespace-then-hash rule).
 *
 * Known ceiling: double-quote escapes are unwrapped literally (`\\n` becomes
 * `n`, not a newline) and multi-line scalars are not supported — name and
 * description are one-line fields in practice. Grow a real YAML dep if that
 * ever stops holding.
 */
function parseScalar(raw: string): string {
	const doubleQuoted = /^"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1];
	if (doubleQuoted !== undefined) {
		return doubleQuoted.replaceAll(/\\(.)/g, "$1");
	}
	const singleQuoted = /^'((?:[^']|'')*)'/.exec(raw)?.[1];
	if (singleQuoted !== undefined) {
		return singleQuoted.replaceAll("''", "'");
	}
	return raw.replace(/(^|\s)#.*$/, "").trim();
}

/**
 * Reads top-level `name` and `description` from leading YAML frontmatter.
 * `subject` names the SKILL.md in the error for unsupported block scalars.
 */
export function probeFrontmatter(content: string, subject: string): BundleFrontmatter {
	const result: BundleFrontmatter = { name: null, description: null };
	const normalized = content.startsWith("\uFEFF") ? content.slice(1) : content;
	const lines = normalized.split(/\r?\n/);

	let opening = 0;
	while (lines[opening]?.trim() === "") {
		opening++;
	}
	if (lines[opening] !== "---") {
		return result;
	}

	const closing = lines.findIndex((line, index) => index > opening && /^---\s*$/.test(line));
	if (closing === -1) {
		return result;
	}

	for (const line of lines.slice(opening + 1, closing)) {
		// Unindented match only — nested keys (e.g. under `metadata:`) don't count.
		const match = /^(name|description):\s*(.*)$/.exec(line);
		const key = match?.[1];
		const value = match?.[2];
		if ((key === "name" || key === "description") && value !== undefined) {
			// A plain scalar cannot start with `|`, `>`, `!`, or `&`: optional tag/anchor properties then
			// `|`/`>` is a block scalar `parseScalar` cannot read.
			if (/^(?:[!&]\S*\s+)*[|>]/.test(value)) {
				throw new Error(
					`${subject} uses a YAML block scalar for \`${key}:\` in SKILL.md frontmatter, which is not supported. ` +
						`Write the value on one line, quoted if it contains special characters.`,
				);
			}
			result[key] = parseScalar(value);
		}
	}
	return result;
}

/** Requires non-empty Agent Skills frontmatter fields. */
export function requireSkillFrontmatter(
	frontmatter: BundleFrontmatter,
	subject: string,
): RequiredSkillFrontmatter {
	if (frontmatter.name === null || frontmatter.name.trim() === "") {
		throw new Error(`${subject} requires a name (\`name:\`) field in SKILL.md frontmatter.`);
	}
	if (frontmatter.description === null || frontmatter.description.trim() === "") {
		throw new Error(
			`${subject} requires a description (\`description:\`) field in SKILL.md frontmatter.`,
		);
	}
	return { name: frontmatter.name, description: frontmatter.description };
}

// ────────────────────────────────────────────────────────────────────────────
// Internal — recursive walk with path-traversal guard
// ────────────────────────────────────────────────────────────────────────────

/**
 * Asserts that `realPath` lies inside (or equals) `canonicalRoot`.
 *
 * The check is performed on canonicalized paths (after `realpath`) so
 * symlinks pointing outside the skill directory root are reliably rejected.
 */
function assertInsideRoot(realPath: string, canonicalRoot: string, originalPath: string): void {
	if (!isWithin(canonicalRoot, realPath)) {
		throw new Error(
			`Extra skill path traversal rejected: "${originalPath}" resolves to "${realPath}", ` +
				`which is outside the skill directory root "${canonicalRoot}".`,
		);
	}
}

interface CollectedFile {
	readonly relPath: string;
	readonly absPath: string;
}

/**
 * Recursively collects file paths under `dir`, rejecting any entry that
 * escapes `canonicalRoot` via symlink.
 *
 * Bundle contents are copied as authored — no implicit name-based filtering.
 * Bundle authors are responsible for keeping `sourceDir` clean (no
 * `node_modules/`, `.git/`, editor cruft, etc.).
 *
 * Cycle protection: directories are tracked by their canonical realpath in
 * `visitedDirs` so symlinks like `loop -> .` or `a/back -> ..` (which all
 * pass the inside-root guard) cannot drive unbounded recursion. The first
 * occurrence is walked; further occurrences are silently skipped.
 */
async function collectBundleEntries(
	dir: string,
	canonicalRoot: string,
	relPrefix: string,
	visitedDirs: Set<string>,
): Promise<Array<CollectedFile>> {
	const { readdir, realpath, stat } = process.getBuiltinModule("node:fs/promises");
	const pathModule = process.getBuiltinModule("node:path");
	// readdir order is filesystem-dependent; sort so reported artifact paths are stable across hosts.
	const entries = (await readdir(dir)).toSorted();
	const collected: Array<CollectedFile> = [];

	for (const name of entries) {
		const absPath = pathModule.join(dir, name);
		const relPath = relPrefix === "" ? name : `${relPrefix}/${name}`;

		const realPath = await realpath(absPath);
		assertInsideRoot(realPath, canonicalRoot, absPath);

		// Use the realpath's stat so symlinks-to-files / symlinks-to-dirs are
		// followed correctly (after the inside-root guard above).
		const realStat = await stat(realPath);
		if (realStat.isDirectory()) {
			if (visitedDirs.has(realPath)) {
				// Already walked (cycle or a second symlink to the same target).
				continue;
			}
			visitedDirs.add(realPath);
			collected.push(...(await collectBundleEntries(absPath, canonicalRoot, relPath, visitedDirs)));
		} else if (realStat.isFile()) {
			collected.push({ relPath, absPath });
		}
		// Other entry types (sockets, FIFOs, etc.) are silently skipped.
	}

	return collected;
}

// ────────────────────────────────────────────────────────────────────────────
// loadBundleFiles
// ────────────────────────────────────────────────────────────────────────────

/** Result of loading a hand-authored bundle: files plus parsed frontmatter. */
export interface LoadedBundle {
	readonly files: ReadonlyArray<RenderedFile>;
	readonly frontmatter: RequiredSkillFrontmatter;
}

function missingSkillMdError(root: string): Error {
	return new Error(
		`Extra skill directory is missing SKILL.md at its root "${root}". ` +
			`Every extra skill directory must contain a top-level SKILL.md file.`,
	);
}

/**
 * Loads the contents of a hand-authored skill bundle and extracts the
 * `name`/`description` it declares in its `SKILL.md` frontmatter.
 *
 * Steps:
 * 1. Resolve `sourceDir` (`file:` URL, or a path relative to the working directory).
 * 2. `realpath` the resolved path; reject if not a directory.
 * 3. Recursively walk, applying a per-entry path-traversal guard against the
 *    canonical root and a directory-cycle guard.
 * 4. Verify `SKILL.md` exists at the bundle root.
 * 5. Probe the frontmatter for `name:` and `description:` — both are required.
 *
 * The returned `frontmatter` becomes the source of truth for the build
 * pipeline and output paths. Crust does not rewrite `SKILL.md`; the bundle
 * author owns it.
 */
export async function loadBundleFiles(sourceDir: string | URL): Promise<LoadedBundle> {
	const { readFile, realpath, stat } = process.getBuiltinModule("node:fs/promises");
	const resolved = resolvePathLike(sourceDir);

	let canonicalRoot: string;
	try {
		canonicalRoot = await realpath(resolved);
	} catch (error) {
		throw new Error(`Extra skill directory "${resolved}" does not exist or is not accessible.`, {
			cause: error,
		});
	}

	const rootStat = await stat(canonicalRoot);
	if (!rootStat.isDirectory()) {
		throw new Error(`Extra skill path "${canonicalRoot}" is not a directory.`);
	}

	// Seed the visited set with the canonical root itself so a child symlink
	// pointing back to root (e.g. `loop -> .`) is rejected on first descent.
	const visitedDirs = new Set<string>([canonicalRoot]);
	const collected = await collectBundleEntries(canonicalRoot, canonicalRoot, "", visitedDirs);
	// Check before reading so an unreadable sibling cannot mask the missing entrypoint.
	if (!collected.some((entry) => entry.relPath === SKILL_MD)) {
		throw missingSkillMdError(canonicalRoot);
	}

	const files = await Promise.all(
		collected.map(async (entry) => ({
			path: entry.relPath,
			content: await readFile(entry.absPath),
		})),
	);

	const skillMd = files.find((f) => f.path === SKILL_MD);
	if (!skillMd) {
		throw missingSkillMdError(canonicalRoot);
	}
	// Decode the bytes already loaded so frontmatter and returned content
	// describe the same snapshot of SKILL.md.
	const skillContent = skillMd.content.toString("utf8");
	const subject = `Extra skill SKILL.md at "${process.getBuiltinModule("node:path").join(canonicalRoot, SKILL_MD)}"`;
	const frontmatter = requireSkillFrontmatter(probeFrontmatter(skillContent, subject), subject);

	return { files, frontmatter };
}
