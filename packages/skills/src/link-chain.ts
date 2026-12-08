import type { BigIntStats } from "node:fs";

import { isErrnoException } from "@crustjs/utils/error";

/** Links followed before giving up, like the kernel's `ELOOP` limit. */
const MAX_LINKS = 40;

function identity(stats: BigIntStats): string {
	return `${stats.dev}:${stats.ino}`;
}

/** Identity of the entry `path` names, its final link followed or not; undefined when missing. */
async function identityOf(path: string, follow: boolean): Promise<string | undefined> {
	const { lstat, stat } = process.getBuiltinModule("node:fs/promises");
	try {
		return identity(
			follow ? await stat(path, { bigint: true }) : await lstat(path, { bigint: true }),
		);
	} catch (error) {
		if (!isErrnoException(error) || error.code !== "ENOENT") {
			throw error;
		}
		return undefined;
	}
}

/**
 * Identities of every entry the filesystem visits to resolve the absolute `path`, one component
 * at a time from the root: each directory, each symlink, and every entry its target visits. With
 * `followFinal` false a final symlink is visited but not followed, as `rm` treats it. The walk
 * stops at a missing entry.
 */
async function visitedEntries(path: string, followFinal: boolean): Promise<Set<string>> {
	const pathModule = process.getBuiltinModule("node:path");
	const { lstat, readlink } = process.getBuiltinModule("node:fs/promises");
	const visited = new Set<string>();
	let links = 0;
	// Resolves `target` from the real directory `from`; returns the real path, or undefined once missing.
	const walk = async (
		from: string,
		target: string,
		followLast: boolean,
	): Promise<string | undefined> => {
		const { root } = pathModule.parse(target);
		let current = root === "" ? from : pathModule.resolve(root);
		// A backslash separates components only on Windows; elsewhere it is part of a file name.
		const names = target.slice(root.length).split(process.platform === "win32" ? /[\\/]/ : "/");
		for (const [index, name] of names.entries()) {
			if (name === "" || name === ".") {
				continue;
			}
			// `current` holds no links, so its parent is the real one.
			if (name === "..") {
				current = pathModule.dirname(current);
				continue;
			}
			const entry = pathModule.join(current, name);
			let stats: BigIntStats;
			try {
				stats = await lstat(entry, { bigint: true });
			} catch (error) {
				if (!isErrnoException(error) || error.code !== "ENOENT") {
					throw error;
				}
				return undefined;
			}
			visited.add(identity(stats));
			if (!stats.isSymbolicLink() || (index === names.length - 1 && !followLast)) {
				current = entry;
				continue;
			}
			if (++links > MAX_LINKS) {
				throw new Error(`Too many symbolic links resolving "${path}".`);
			}
			const reached = await walk(current, await readlink(entry), true);
			if (reached === undefined) {
				return undefined;
			}
			current = reached;
		}
		return current;
	};
	await walk(path, path, followFinal);
	return visited;
}

/**
 * Whether resolving `path` passes through the entry `entry` names (its final link not followed),
 * so removing that entry would break `path`. Compares identities, not spellings, so links
 * anywhere in either path count.
 */
export async function resolvesThrough(path: string, entry: string): Promise<boolean> {
	const removed = await identityOf(entry, false);
	return removed !== undefined && (await visitedEntries(path, true)).has(removed);
}

/**
 * Whether removing `entry` (unlinked, not followed) would break `path`, or would remove part of
 * the directory `path` leads to.
 */
export async function removalReaches(entry: string, path: string): Promise<boolean> {
	if (await resolvesThrough(path, entry)) {
		return true;
	}
	const target = await identityOf(path, true);
	return target !== undefined && (await visitedEntries(entry, false)).has(target);
}
