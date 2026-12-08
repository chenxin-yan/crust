// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — Cross-platform path resolution for config/data/state/cache
// ────────────────────────────────────────────────────────────────────────────

import type { posix } from "node:path";

import { CrustStoreError } from "./errors.ts";

// ────────────────────────────────────────────────────────────────────────────
// Platform environment — injectable for testing
// ────────────────────────────────────────────────────────────────────────────

/**
 * Encapsulates runtime environment values needed for path resolution.
 *
 * Exposed as a parameter to allow deterministic testing without mutating
 * `process.env` or `process.platform`.
 */
export interface PlatformEnv {
	/** Operating system platform identifier (e.g. `"linux"`, `"darwin"`, `"win32"`). */
	platform: string;
	/** Environment variables map. */
	env: Record<string, string | undefined>;
	/** User home directory path. */
	homedir: string;
}

/**
 * Returns the current runtime environment for path resolution.
 *
 * @returns Platform environment values sourced from `process` and `os.homedir()`.
 */
function getRuntimeEnv(): PlatformEnv {
	return {
		platform: process.platform,
		env: process.env,
		homedir: process.getBuiltinModule("node:os").homedir(),
	};
}

// ────────────────────────────────────────────────────────────────────────────
// Path validation helpers
// ────────────────────────────────────────────────────────────────────────────

function validateNonEmpty(value: string, field: "appName" | "name" | "dirPath"): void {
	if (!value.trim()) {
		throw new CrustStoreError("PATH", `${field} must be a non-empty string`, { path: value });
	}
}

/** Validates a single path segment: `appName` or the store `name`. */
function validateSegment(value: string, field: "appName" | "name"): void {
	validateNonEmpty(value, field);

	if (value.includes("/") || value.includes("\\")) {
		throw new CrustStoreError("PATH", `${field} must not contain path separators`, { path: value });
	}

	// The directory itself or its parent, not a directory of the app's own.
	if (field === "appName" && (value === "." || value === "..")) {
		throw new CrustStoreError("PATH", 'appName must not be "." or ".."', { path: value });
	}

	if (field === "name" && value.endsWith(".json")) {
		throw new CrustStoreError("PATH", "name must not include the .json extension", { path: value });
	}
}

/**
 * Whether `path` names the same place from any working directory, by the rules of `pathModule`
 * (the host's by default; `posix` and `win32` share one type). Windows' `isAbsolute` also
 * accepts a path rooted on the current drive (`\dir`), which moves when the working directory
 * changes drive.
 */
export function isFullyQualified(
	path: string,
	pathModule: typeof posix = process.getBuiltinModule("node:path"),
): boolean {
	const { isAbsolute, parse, sep } = pathModule;
	// The root of `\dir`, and of `\\server` without a share, is the separator alone.
	return isAbsolute(path) && (sep === "/" || parse(path).root.length > 1);
}

function validateDirPath(value: string): void {
	validateNonEmpty(value, "dirPath");

	// The host's rule, since the store opens the path: `C:\\dir` is relative outside Windows.
	if (!isFullyQualified(value)) {
		throw new CrustStoreError("PATH", "dirPath must be an absolute path", { path: value });
	}

	if (value.endsWith(".json")) {
		throw new CrustStoreError(
			"PATH",
			"dirPath must be a directory path, not a file path (should not end with .json)",
			{ path: value },
		);
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Internal: platform directory resolver
// ────────────────────────────────────────────────────────────────────────────

const DIRECTORY_CONFIG = {
	config: {
		xdg: "XDG_CONFIG_HOME",
		unixFallback: [".config"],
		windowsEnv: "APPDATA",
		windowsFallback: ["AppData", "Roaming"],
		windowsSuffix: [],
	},
	data: {
		xdg: "XDG_DATA_HOME",
		unixFallback: [".local", "share"],
		windowsEnv: "LOCALAPPDATA",
		windowsFallback: ["AppData", "Local"],
		windowsSuffix: ["Data"],
	},
	state: {
		xdg: "XDG_STATE_HOME",
		unixFallback: [".local", "state"],
		windowsEnv: "LOCALAPPDATA",
		windowsFallback: ["AppData", "Local"],
		windowsSuffix: ["State"],
	},
	cache: {
		xdg: "XDG_CACHE_HOME",
		unixFallback: [".cache"],
		windowsEnv: "LOCALAPPDATA",
		windowsFallback: ["AppData", "Local"],
		windowsSuffix: ["Cache"],
	},
} as const;

function resolvePlatformDir(
	kind: keyof typeof DIRECTORY_CONFIG,
	appName: string,
	env = getRuntimeEnv(),
): string {
	validateSegment(appName, "appName");
	const config = DIRECTORY_CONFIG[kind];
	const windows = env.platform === "win32";

	if (!windows && env.platform !== "linux" && env.platform !== "darwin") {
		throw new CrustStoreError("PATH", `Unsupported platform: ${env.platform}`, {
			path: env.platform,
		});
	}

	const { join, posix, win32 } = process.getBuiltinModule("node:path");
	const pathModule = windows ? win32 : posix;
	const variable = windows ? config.windowsEnv : config.xdg;
	const suffix = windows ? config.windowsSuffix : [];
	const configured = env.env[variable];
	// The XDG Base Directory spec says relative values are invalid and must be ignored; APPDATA gets the same rule.
	if (configured && isFullyQualified(configured, pathModule)) {
		return join(configured, appName, ...suffix);
	}

	// `os.homedir()` returns HOME / USERPROFILE verbatim, so a relative one would resolve against the cwd.
	if (!isFullyQualified(env.homedir, pathModule)) {
		throw new CrustStoreError(
			"PATH",
			`Cannot resolve the ${kind} directory: home directory "${env.homedir}" is not absolute; set ${windows ? "USERPROFILE" : "HOME"} or ${variable} to an absolute path`,
			{ path: env.homedir },
		);
	}
	const fallback = windows ? config.windowsFallback : config.unixFallback;
	return join(env.homedir, ...fallback, appName, ...suffix);
}

// ────────────────────────────────────────────────────────────────────────────
// configDir — Platform-standard config directory
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolves the platform-standard config directory for the given app.
 *
 * Platform conventions:
 * - **Linux / macOS**: `$XDG_CONFIG_HOME/<appName>` or `~/.config/<appName>`
 * - **Windows**: `%APPDATA%/<appName>` or `~/AppData/Roaming/<appName>`
 *
 * macOS uses XDG conventions for consistency with Linux.
 *
 * @param appName - Application name used as directory name. Must be a non-empty
 *   string without path separators, and not `.` or `..`.
 * @param env - Optional platform environment override for testing.
 * @returns Absolute path to the app's config directory.
 * @throws {CrustStoreError} `PATH` if `appName` is invalid, the platform is unsupported,
 *   or the default location needs a home directory that is not an absolute path.
 *
 * @example
 * ```ts
 * import { configDir } from "@crustjs/store";
 *
 * const dir = configDir("my-cli");
 * // → "/home/user/.config/my-cli" (Linux)
 * // → "/Users/user/.config/my-cli" (macOS)
 * // → "C:\\Users\\user\\AppData\\Roaming\\my-cli" (Windows)
 * ```
 */
export function configDir(appName: string, env?: PlatformEnv): string {
	return resolvePlatformDir("config", appName, env);
}

// ────────────────────────────────────────────────────────────────────────────
// dataDir — Platform-standard data directory
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolves the platform-standard data directory for the given app.
 *
 * Platform conventions:
 * - **Linux / macOS**: `$XDG_DATA_HOME/<appName>` or `~/.local/share/<appName>`
 * - **Windows**: `%LOCALAPPDATA%/<appName>/Data` or `~/AppData/Local/<appName>/Data`
 *
 * macOS uses XDG conventions for consistency with Linux.
 *
 * @param appName - Application name used as directory name. Must be a non-empty
 *   string without path separators, and not `.` or `..`.
 * @param env - Optional platform environment override for testing.
 * @returns Absolute path to the app's data directory.
 * @throws {CrustStoreError} `PATH` if `appName` is invalid, the platform is unsupported,
 *   or the default location needs a home directory that is not an absolute path.
 *
 * @example
 * ```ts
 * import { dataDir } from "@crustjs/store";
 *
 * const dir = dataDir("my-cli");
 * // → "/home/user/.local/share/my-cli" (Linux)
 * // → "/Users/user/.local/share/my-cli" (macOS)
 * // → "C:\\Users\\user\\AppData\\Local\\my-cli\\Data" (Windows)
 * ```
 */
export function dataDir(appName: string, env?: PlatformEnv): string {
	return resolvePlatformDir("data", appName, env);
}

// ────────────────────────────────────────────────────────────────────────────
// stateDir — Platform-standard state directory
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolves the platform-standard state directory for the given app.
 *
 * Platform conventions:
 * - **Linux / macOS**: `$XDG_STATE_HOME/<appName>` or `~/.local/state/<appName>`
 * - **Windows**: `%LOCALAPPDATA%/<appName>/State` or `~/AppData/Local/<appName>/State`
 *
 * macOS uses XDG conventions for consistency with Linux.
 *
 * @param appName - Application name used as directory name. Must be a non-empty
 *   string without path separators, and not `.` or `..`.
 * @param env - Optional platform environment override for testing.
 * @returns Absolute path to the app's state directory.
 * @throws {CrustStoreError} `PATH` if `appName` is invalid, the platform is unsupported,
 *   or the default location needs a home directory that is not an absolute path.
 *
 * @example
 * ```ts
 * import { stateDir } from "@crustjs/store";
 *
 * const dir = stateDir("my-cli");
 * // → "/home/user/.local/state/my-cli" (Linux)
 * // → "/Users/user/.local/state/my-cli" (macOS)
 * // → "C:\\Users\\user\\AppData\\Local\\my-cli\\State" (Windows)
 * ```
 */
export function stateDir(appName: string, env?: PlatformEnv): string {
	return resolvePlatformDir("state", appName, env);
}

// ────────────────────────────────────────────────────────────────────────────
// cacheDir — Platform-standard cache directory
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolves the platform-standard cache directory for the given app.
 *
 * Platform conventions:
 * - **Linux / macOS**: `$XDG_CACHE_HOME/<appName>` or `~/.cache/<appName>`
 * - **Windows**: `%LOCALAPPDATA%/<appName>/Cache` or `~/AppData/Local/<appName>/Cache`
 *
 * macOS uses XDG conventions for consistency with Linux.
 *
 * @param appName - Application name used as directory name. Must be a non-empty
 *   string without path separators, and not `.` or `..`.
 * @param env - Optional platform environment override for testing.
 * @returns Absolute path to the app's cache directory.
 * @throws {CrustStoreError} `PATH` if `appName` is invalid, the platform is unsupported,
 *   or the default location needs a home directory that is not an absolute path.
 *
 * @example
 * ```ts
 * import { cacheDir } from "@crustjs/store";
 *
 * const dir = cacheDir("my-cli");
 * // → "/home/user/.cache/my-cli" (Linux)
 * // → "/Users/user/.cache/my-cli" (macOS)
 * // → "C:\\Users\\user\\AppData\\Local\\my-cli\\Cache" (Windows)
 * ```
 */
export function cacheDir(appName: string, env?: PlatformEnv): string {
	return resolvePlatformDir("cache", appName, env);
}

// ────────────────────────────────────────────────────────────────────────────
// resolveStorePath — Internal file path construction
// ────────────────────────────────────────────────────────────────────────────

/**
 * Constructs the absolute store file path from a directory and store name.
 *
 * Validates `dirPath` (must be absolute, not end in `.json`), `name`
 * (no path separators, no `.json` suffix) and `extension` (a format's: no path
 * separators, no leading dot), then joins them as `<dirPath>/<name>.<extension>`. A file name
 * ending in `.lock` or `.lock.recover` is refused: it is another store's lock file. On Windows, so is
 * one with a `:`, which names a stream of a file.
 *
 * @param dirPath - Absolute directory path.
 * @param name - Store name used as the filename.
 * @param extension - The file's extension, without the dot.
 * @returns Absolute path to the store file.
 * @throws {CrustStoreError} `PATH` if `dirPath`, `name` or `extension` is invalid.
 */
export function resolveStorePath(dirPath: string, name: string, extension = "json"): string {
	validateDirPath(dirPath);
	validateSegment(name, "name");
	if (!/^[^./\\][^/\\]*$/.test(extension)) {
		throw new CrustStoreError(
			"PATH",
			'format.extension must be a file extension without its dot, such as "toml"',
			{ path: extension },
		);
	}
	const fileName = `${name}.${extension}`;
	const windows = process.platform === "win32";
	// On Windows `:` names a stream of a file: `notes.json.lock:$DATA` is the lock file itself.
	if (windows && fileName.includes(":")) {
		throw new CrustStoreError("PATH", 'a store file name must not contain ":" on Windows', {
			path: fileName,
		});
	}
	// A lock writers remove when old, or a `.recover` file that blocks a strict lock's recovery. Case
	// is ignored on Windows and macOS; Windows also drops trailing dots and spaces.
	if ((windows ? /\.lock(?:\.recover)?[. ]*$/i : /\.lock(?:\.recover)?$/i).test(fileName)) {
		throw new CrustStoreError(
			"PATH",
			'a store file name must not end in ".lock" or ".lock.recover": that is another store\'s lock file',
			{ path: fileName },
		);
	}
	return process.getBuiltinModule("node:path").join(dirPath, fileName);
}
