import { isErrnoException } from "./error.ts";

/** Returns whether child is parent itself or lies below it. */
export function isWithin(parent: string, child: string): boolean {
	const pathModule = process.getBuiltinModule("node:path");
	const path = pathModule.relative(parent, child);
	return (
		path === "" ||
		(!pathModule.isAbsolute(path) && path !== ".." && !path.startsWith(`..${pathModule.sep}`))
	);
}

/**
 * `raw` with a leading `~` replaced by the home directory (`~user` stays literal):
 * no shell expands it in `--flag=~/x`, a prompt answer, or an environment value.
 *
 * Use it alone for a path opened on the spot, such as an `@path`: the filesystem
 * then walks `..` through symlinks, which {@link resolveUserPath} collapses first.
 */
export function expandHome(raw: string): string {
	const home = process.platform === "win32" ? /^~(?=[\\/]|$)/ : /^~(?=\/|$)/;
	// A replacer function keeps `$` sequences in the home directory literal.
	return raw.replace(home, () => process.getBuiltinModule("node:os").homedir());
}

/**
 * Absolute path for a path the end user typed: a flag or positional value, a
 * prompt answer, or an environment variable. A leading `~` is the home directory
 * ({@link expandHome}) and a relative path resolves against the working directory.
 *
 * @throws {Error} when `raw` is empty.
 */
export function resolveUserPath(raw: string): string {
	if (raw === "") {
		throw new Error("Path cannot be empty");
	}
	return process.getBuiltinModule("node:path").resolve(expandHome(raw));
}

/**
 * Absolute path for a path passed in code, with Node `fs` semantics: a `file:`
 * `URL` object is converted, and a relative string resolves against the working
 * directory. `~` and `file://` strings stay literal.
 *
 * @throws {Error} when `input` is an empty string or a URL that is not `file:`.
 */
export function resolvePathLike(input: string | URL): string {
	if (typeof input !== "string") {
		if (input.protocol !== "file:") {
			throw new Error(`Path URL must use the file: protocol, got "${input.protocol}".`);
		}
		return process.getBuiltinModule("node:url").fileURLToPath(input);
	}
	if (input === "") {
		throw new Error("Path cannot be empty");
	}
	return process.getBuiltinModule("node:path").resolve(input);
}

/** Links followed before giving up, like the kernel's `ELOOP` limit. */
const MAX_LINKS = 40;

/** An entry a path walk visits. */
export interface PathEntry {
	/** Device from `lstat`. */
	readonly dev: bigint;
	/** File ID from `lstat`; zero on a filesystem that reports none. */
	readonly ino: bigint;
	/**
	 * Absolute path, with no symlink in it, the walk reached the entry by. Where `ino` is zero it is
	 * spelled as the filesystem does (`realpathSync.native`), a symlink keeping its own name.
	 */
	readonly path: string;
}

/**
 * Whether `a` and `b` are, or may be, the same entry: the same device and file ID or, where the
 * filesystem reports file ID zero, the same path. Paths that differ only in letter case or Unicode
 * normalization may name one entry on a volume that ignores them, so they count as the same.
 */
export function isSameEntry(a: PathEntry, b: PathEntry): boolean {
	if (a.dev !== b.dev) {
		return false;
	}
	if (a.ino !== 0n || b.ino !== 0n) {
		return a.ino === b.ino;
	}
	return a.path.normalize("NFC").toLowerCase() === b.path.normalize("NFC").toLowerCase();
}

/** What {@link walkPath} found. */
export interface PathWalk {
	/** Every entry visited, in order. */
	readonly visited: ReadonlyArray<PathEntry>;
	/** The entry the path names; undefined when the walk stopped at a missing entry. */
	readonly reached: PathEntry | undefined;
}

/** `read()`, or undefined when what it reads was removed (`ENOENT`). */
function unlessMissing<T>(read: () => T): T | undefined {
	try {
		return read();
	} catch (error) {
		if (isErrnoException(error) && error.code === "ENOENT") {
			return undefined;
		}
		throw error;
	}
}

/**
 * Every entry the filesystem visits to resolve the absolute `path`, one component at a time from
 * the root: the root, each directory, each symlink, and every entry its target visits, applying
 * `..` to the real directory a link leads to. With `followFinal` false a final symlink is visited
 * but not followed, as `rm` treats it. The walk stops at a missing entry.
 *
 * @throws {Error} after following 40 links; when the filesystem finds `path` but the walk cannot
 * reach it, as through an extended UNC root (`\\?\UNC\server\share`); and on any filesystem error
 * but a missing entry.
 */
export function walkPath(path: string, followFinal: boolean): PathWalk {
	const pathModule = process.getBuiltinModule("node:path");
	const { lstatSync, readlinkSync, realpathSync, statSync } = process.getBuiltinModule("node:fs");
	// The entry at the link-free `entryPath`, its final link not followed; undefined when missing.
	const entryAt = (entryPath: string) => {
		const stats = lstatSync(entryPath, { bigint: true, throwIfNoEntry: false });
		if (stats === undefined) {
			return undefined;
		}
		// Without a file ID the path names the entry, so another spelling of it (a short name,
		// `\\?\`, letter case) must compare equal.
		const spelled =
			stats.ino !== 0n
				? entryPath
				: unlessMissing(() =>
						stats.isSymbolicLink()
							? pathModule.join(
									realpathSync.native(pathModule.dirname(entryPath)),
									pathModule.basename(entryPath),
								)
							: realpathSync.native(entryPath),
					);
		return spelled === undefined
			? undefined
			: { stats, entry: { dev: stats.dev, ino: stats.ino, path: spelled } };
	};
	const visited: Array<PathEntry> = [];
	// The entry `current` names, once visited.
	let reached: PathEntry | undefined;
	// Whether `current` is a directory.
	let directory = true;
	let links = 0;
	// Resolves `target` from the real directory `from`; returns the real path, or undefined once missing.
	const walk = (from: string, target: string, followLast: boolean): string | undefined => {
		const { root } = pathModule.parse(target);
		let current = root === "" ? from : pathModule.resolve(root);
		reached = undefined;
		directory = true;
		if (root !== "") {
			const found = entryAt(current);
			if (found === undefined) {
				return undefined;
			}
			visited.push(found.entry);
			reached = found.entry;
		}
		// A backslash separates components only on Windows; elsewhere it is part of a file name.
		const names = target.slice(root.length).split(process.platform === "win32" ? /[\\/]/ : "/");
		for (const [index, name] of names.entries()) {
			if (name === "" || name === "." || name === "..") {
				// After anything but a directory the filesystem decides: POSIX refuses (`ENOTDIR`).
				if (
					!directory &&
					lstatSync(`${current}${pathModule.sep}${name}`, { throwIfNoEntry: false }) === undefined
				) {
					return undefined;
				}
				// `current` holds no links, so its parent is the real one.
				if (name === "..") {
					current = pathModule.dirname(current);
					reached = undefined;
					directory = true;
				}
				continue;
			}
			const entry = pathModule.join(current, name);
			const found = entryAt(entry);
			if (found === undefined) {
				return undefined;
			}
			visited.push(found.entry);
			if (!found.stats.isSymbolicLink() || (index === names.length - 1 && !followLast)) {
				current = entry;
				reached = found.entry;
				directory = found.stats.isDirectory();
				continue;
			}
			if (++links > MAX_LINKS) {
				throw new Error(`Too many symbolic links resolving "${path}".`);
			}
			// Removed since `entryAt` saw it, when undefined.
			const link = unlessMissing(() => readlinkSync(entry));
			const real = link === undefined ? undefined : walk(current, link, true);
			if (real === undefined) {
				return undefined;
			}
			current = real;
		}
		return current;
	};
	const real = walk("", path, followFinal);
	// The filesystem finds what the walk could not reach, as through a root the walk does not take
	// apart (`\\?\UNC\server\share`): which entries `path` passes through is then unknown.
	if (
		real === undefined &&
		(followFinal ? statSync : lstatSync)(path, { throwIfNoEntry: false }) !== undefined
	) {
		throw new Error(`Cannot tell which entries resolving "${path}" passes through.`);
	}
	// A path ending in `..` names a directory the walk did not visit last.
	return {
		visited,
		reached: real === undefined ? undefined : (reached ?? entryAt(real)?.entry),
	};
}

/**
 * Whether resolving the absolute `path` passes, or may pass, through the entry the absolute
 * `entry` names (its final link not followed), so removing that entry would break `path`.
 */
export function resolvesThrough(path: string, entry: string): boolean {
	const removed = walkPath(entry, false).reached;
	return (
		removed !== undefined &&
		walkPath(path, true).visited.some((visited) => isSameEntry(visited, removed))
	);
}

/**
 * Whether removing the absolute `entry` (unlinked, not followed) would, or may, break the
 * absolute `path` or remove part of the directory `path` leads to.
 */
export function removalReaches(entry: string, path: string): boolean {
	const removal = walkPath(entry, false);
	const resolution = walkPath(path, true);
	const { reached: removed } = removal;
	const { reached: target } = resolution;
	return (
		(removed !== undefined &&
			resolution.visited.some((visited) => isSameEntry(visited, removed))) ||
		(target !== undefined && removal.visited.some((visited) => isSameEntry(visited, target)))
	);
}
