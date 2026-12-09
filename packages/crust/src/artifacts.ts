import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	readlinkSync,
	realpathSync,
	statSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

import { isWithin } from "@crustjs/utils/path";

/**
 * Whether resolving the existing `path` passes through `dir`, following each link on the way
 * as the filesystem does. Entries are compared by identity, so `.CRUST` on a case-insensitive
 * volume is `.crust`, and a link that `dir` holds counts even when its target lies elsewhere.
 */
export function resolvesThrough(path: string, dir: string): boolean {
	const target = lstatSync(dir, { bigint: true, throwIfNoEntry: false });
	// An inode of 0 identifies nothing (some Windows filesystems report it for every file).
	if (target === undefined || target.ino === 0n) {
		return false;
	}
	const separator = process.platform === "win32" ? /[\\/]/ : /\//;
	const pending = [path];
	let current = "";
	while (pending.length > 0) {
		const part = pending.shift() ?? "";
		const { root } = parse(part);
		if (root !== "" || separator.test(part)) {
			current = root === "" ? current : root;
			pending.unshift(...part.slice(root.length).split(separator));
			continue;
		}
		if (part === "" || part === ".") {
			continue;
		}
		if (part === "..") {
			current = dirname(current);
			continue;
		}
		const next = join(current, part);
		const stat = lstatSync(next, { bigint: true });
		if (stat.dev === target.dev && stat.ino === target.ino) {
			return true;
		}
		if (stat.isSymbolicLink()) {
			pending.unshift(readlinkSync(next));
		} else {
			current = next;
		}
	}
	return false;
}

/**
 * `crust.include` directories normalized to cwd-relative POSIX names. They are
 * staged exactly like Extension artifacts.
 */
export function collectIncludeDirs(
	cwd: string,
	outputDirs: ReadonlyArray<string>,
	include: ReadonlyArray<string>,
	artifactNames: ReadonlyArray<string>,
): Array<string> {
	const names = [...artifactNames];
	const includeDirs: Array<string> = [];
	for (const entry of include) {
		const dir = resolve(cwd, entry);
		const name = relative(cwd, dir);
		if (isAbsolute(entry) || name === "" || !isWithin(cwd, dir)) {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} must be a directory inside the project root ${cwd}.`,
			);
		}
		if (!existsSync(dir) || !statSync(dir).isDirectory()) {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} is not a directory: ${dir}`,
			);
		}
		// The lexical check above passes a symlink to anywhere, and the staged copy
		// dereferences every symlink it meets, so the directory and everything
		// reachable inside it must really live inside the project too.
		assertResolvesInsideProject(cwd, entry, dir, outputDirs);
		// The build replaces its output, and copying a directory into itself fails midway.
		const output = outputDirs.find(
			(outputDir) => isWithin(outputDir, dir) || isWithin(dir, outputDir),
		);
		if (output !== undefined) {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} overlaps the build output directory ${output}, which crust build replaces.`,
			);
		}
		// Staged names are compared case-folded: on a case-insensitive destination
		// `Bin` or `Assets` addresses the same directory as `bin` or `assets`.
		if (name.toLowerCase().split(sep)[0] === "bin") {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} conflicts with the generated npm bin directory.\n  Include a directory with a different top-level name.`,
			);
		}
		const posixName = name.replaceAll(sep, "/");
		const key = posixName.toLowerCase();
		// A nested include under an artifact name (or vice versa) would silently merge into it.
		const overlap = names.find((staged) => {
			const stagedKey = staged.toLowerCase();
			return (
				stagedKey === key || stagedKey.startsWith(`${key}/`) || key.startsWith(`${stagedKey}/`)
			);
		});
		if (overlap !== undefined) {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} overlaps "${overlap}", which is already staged (duplicate include or Extension artifact directory).`,
			);
		}
		names.push(posixName);
		includeDirs.push(posixName);
	}
	return includeDirs;
}

/**
 * Names a template ships on purpose that `npm pack`/`npm publish` drop from
 * every directory of a package whatever its `files` says, in any letter case.
 * A dropped `.gitignore` or `.npmignore` also acts as ignore rules for its own
 * directory. The rest of npm's ignore list (`.DS_Store`, `*.orig`, …) is junk
 * nobody means to publish, so it stays silently dropped.
 */
const NPM_DROPPED_NAME = /^\.(?:gitignore|npmignore|npmrc)$/i;

/**
 * Walks `dir` the way the dereferencing copy will (through symlinked
 * directories) and rejects any path whose real location leaves the project
 * or that resolves through one of `outputDirs` or a directory between it and
 * the project, and any {@link NPM_DROPPED_NAME} name.
 */
function assertResolvesInsideProject(
	cwd: string,
	entry: string,
	dir: string,
	outputDirs: ReadonlyArray<string>,
): void {
	const realCwd = realpathSync(cwd);
	// A link to `.crust.lock` before its stage exists would copy the stage into itself.
	const protectedDirs = outputDirs.flatMap((outputDir) => {
		const dirs: Array<string> = [];
		for (
			let path = outputDir;
			path !== cwd && path !== realCwd && (isWithin(cwd, path) || isWithin(realCwd, path));
			path = dirname(path)
		) {
			dirs.push(path);
		}
		return dirs;
	});
	const protectedIds = protectedDirs.flatMap((outputDir) => {
		const stat = lstatSync(outputDir, { bigint: true, throwIfNoEntry: false });
		return stat === undefined || stat.ino === 0n ? [] : [{ outputDir, stat }];
	});
	const seen = new Set<string>();
	const npmDropped: Array<string> = [];
	const walk = (path: string): void => {
		const real = realpathSync(path);
		if (!isWithin(realCwd, real)) {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} resolves outside the project root: ${relative(cwd, path)} -> ${real}`,
			);
		}
		const stat = lstatSync(path, { bigint: true });
		// Below a checked parent, an entry that is not a link leads into a protected directory
		// only by being one, so only the root and links pay for resolving their whole path.
		const output =
			path === dir || stat.isSymbolicLink()
				? protectedDirs.find((outputDir) => resolvesThrough(path, outputDir))
				: protectedIds.find(({ stat: id }) => id.dev === stat.dev && id.ino === stat.ino)
						?.outputDir;
		if (output !== undefined) {
			throw new Error(
				`package.json crust.include entry ${JSON.stringify(entry)} overlaps the build output directory ${output}, which crust build replaces: ${relative(cwd, path)} -> ${real}`,
			);
		}
		if (NPM_DROPPED_NAME.test(basename(path))) {
			npmDropped.push(relative(cwd, path));
		}
		// A symlink back to an ancestor would otherwise recurse forever.
		if (seen.has(real) || !(stat.isSymbolicLink() ? statSync(path) : stat).isDirectory()) {
			return;
		}
		seen.add(real);
		for (const child of readdirSync(path)) {
			walk(join(path, child));
		}
	};
	walk(dir);
	if (npmDropped.length > 0) {
		const listed = npmDropped
			.toSorted()
			.map((path) => `\n  ${path}`)
			.join("");
		throw new Error(
			`package.json crust.include entry ${JSON.stringify(entry)} contains files npm leaves out of published packages:${listed}\n  Rename each (e.g. .gitignore -> _gitignore) and restore the name when your CLI copies it; scaffold() from @crustjs/create turns a leading _ on a file name into a dot.`,
		);
	}
}

export type ArtifactOwner = { command: string; directory: boolean; path: string };

/**
 * Copies one entry's Extension build hook output into the shared artifact
 * directory. Identically spelled directories merge, and so does a file another
 * entry already wrote at the same path with the same bytes (one API's data shared
 * by several bins); case-only aliases, a file with other bytes and a file/directory
 * mismatch at a path another entry already produced are an error, so no entry's
 * hooks can replace another's output. `owners` tracks case-folded POSIX-relative paths across
 * entries, including directories so file/ancestor conflicts are portable.
 */
export function mergeEntryArtifacts(
	entryOutDir: string,
	artifactDir: string,
	command: string,
	owners: Map<string, ArtifactOwner>,
): void {
	const merge = (relativeDir: string): void => {
		for (const dirent of readdirSync(join(entryOutDir, relativeDir), { withFileTypes: true })) {
			const relativePath = relativeDir ? `${relativeDir}/${dirent.name}` : dirent.name;
			if (!dirent.isDirectory() && !dirent.isFile()) {
				throw new Error(
					`Build artifact "${relativePath}" from bin ${JSON.stringify(command)} must use regular files and directories, not symlinks or other file types.`,
				);
			}
			const source = join(entryOutDir, relativePath);
			const destination = join(artifactDir, relativePath);
			const key = relativePath.toLowerCase();
			const owner = owners.get(key);
			const existing = lstatSync(destination, { throwIfNoEntry: false });
			if (
				dirent.isFile() &&
				owner?.path === relativePath &&
				existing?.isFile() === true &&
				readFileSync(source).equals(readFileSync(destination))
			) {
				continue;
			}
			if (
				(owner && !(dirent.isDirectory() && owner.directory && owner.path === relativePath)) ||
				(existing && !(dirent.isDirectory() && existing.isDirectory()))
			) {
				throw new Error(
					`Build artifact "${relativePath}" is written by both bin ${JSON.stringify(owner?.command ?? "an earlier bin")} and ${JSON.stringify(command)}.\n  Extension build hooks of different commands must write distinct paths under ${artifactDir}.`,
				);
			}
			if (!owner) {
				owners.set(key, { command, directory: dirent.isDirectory(), path: relativePath });
			}
			if (dirent.isDirectory()) {
				mkdirSync(destination, { recursive: true });
				merge(relativePath);
			} else {
				mkdirSync(dirname(destination), { recursive: true });
				copyFileSync(source, destination);
			}
		}
	};
	const root = lstatSync(entryOutDir, { throwIfNoEntry: false });
	if (root === undefined) {
		return;
	}
	if (!root.isDirectory()) {
		throw new Error(
			`Build artifact directory for bin ${JSON.stringify(command)} must be a directory, not a symlink or other file type: ${entryOutDir}`,
		);
	}
	merge("");
}

type CollectedArtifacts = { names: Array<string>; manPages: Array<string> };

export function collectArtifacts(artifactOutDir: string | undefined): CollectedArtifacts {
	if (!artifactOutDir || !existsSync(artifactOutDir)) {
		return { names: [], manPages: [] };
	}

	// Hooks own unique top-level directories; loose files are ignored. Staged
	// builds clear previous output before hooks run.
	const names = readdirSync(artifactOutDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.toSorted();
	// Staged packages generate their own bin/ (resolver + platform binaries); a
	// hook artifact named bin (in any case, for case-insensitive destinations)
	// would merge into it and could overwrite them.
	const binName = names.find((name) => name.toLowerCase() === "bin");
	if (binName !== undefined) {
		throw new Error(
			`Artifact directory "${binName}" in ${artifactOutDir} conflicts with the generated npm bin directory.\n  Emit build artifacts under a different top-level name.`,
		);
	}
	const manPages = names.includes("man")
		? readdirSync(join(artifactOutDir, "man"), { withFileTypes: true })
				.filter((entry) => entry.isFile())
				.map((entry) => entry.name)
				.toSorted()
		: [];

	return { names, manPages };
}
