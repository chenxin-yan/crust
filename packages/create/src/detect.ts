import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { packageManagerFromUserAgent } from "@crustjs/utils/package-manager";
import type { PackageManager } from "@crustjs/utils/package-manager";

// ────────────────────────────────────────────────────────────────────────────
// Package Manager Detection
// ────────────────────────────────────────────────────────────────────────────

export { type PackageManager, packageManagerFromUserAgent };

/**
 * Lockfile names mapped to their package manager.
 *
 * Checked in order: bun → pnpm → yarn → npm.
 */
const LOCKFILE_MAP: ReadonlyArray<readonly [string, PackageManager]> = [
	["bun.lock", "bun"],
	["bun.lockb", "bun"],
	["pnpm-lock.yaml", "pnpm"],
	["yarn.lock", "yarn"],
	["package-lock.json", "npm"],
];

/**
 * Detect the package manager for a project directory.
 *
 * Detection strategy (first match wins):
 * 1. Check for lockfiles in `cwd` (bun.lock/bun.lockb → pnpm-lock.yaml → yarn.lock → package-lock.json)
 * 2. Parse the `npm_config_user_agent` environment variable, which package managers set for the
 *    scripts and `create` commands they run
 *
 * @param cwd - The directory to check for lockfiles. Defaults to `process.cwd()`.
 * @returns The detected package manager name: `"bun"`, `"pnpm"`, `"yarn"`, or `"npm"`, or
 *   `undefined` when neither source names one, so the caller picks its own fallback.
 *
 * @example
 * ```ts
 * const pm = detectPackageManager("./my-project");
 * // => "bun" (if bun.lock exists)
 * ```
 */
export function detectPackageManager(cwd?: string): PackageManager | undefined {
	const dir = cwd ?? process.cwd();

	// Check lockfiles in priority order
	for (const [lockfile, manager] of LOCKFILE_MAP) {
		if (existsSync(join(dir, lockfile))) {
			return manager;
		}
	}

	return packageManagerFromUserAgent(process.env.npm_config_user_agent) ?? undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// Git Helpers
// ────────────────────────────────────────────────────────────────────────────

/**
 * Check whether a directory is inside an existing git repository.
 *
 * Uses `git rev-parse --is-inside-work-tree` to detect any enclosing repo,
 * including parent directories. Useful for skipping `git init` prompts when
 * scaffolding inside a monorepo or existing project.
 *
 * @param cwd - The directory to check. Defaults to `process.cwd()`.
 * @returns `true` if the directory is inside a git work tree, `false` otherwise.
 *
 * @example
 * ```ts
 * if (isInGitRepo("./my-project")) {
 *   // Skip git init — already inside a repo
 * }
 * ```
 */
export function isInGitRepo(cwd?: string): boolean {
	try {
		const result = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
			cwd: cwd ?? process.cwd(),
			stdio: "ignore",
		});
		return result.status === 0;
	} catch {
		return false;
	}
}
