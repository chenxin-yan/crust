import type { PackageManager } from "@crustjs/utils/package-manager";
import { isCI } from "@crustjs/utils/terminal";

import { defineExtension } from "../api/extension.ts";
import type { NamedRootExtension, RootMetaKey } from "../api/extension.ts";
import type { NoKeys, OutputStream } from "../types.ts";

export type UpdateNotifierPackageManager = PackageManager;

export type UpdateCommandResolver = (info: {
	packageName: string;
	packageManager: UpdateNotifierPackageManager;
}) => string;

export interface UpdateNotifierState {
	lastCheckedAt: number;
	latestVersion?: string | undefined;
	lastNotifiedVersion?: string | undefined;
}

export interface UpdateNotifierCacheAdapter {
	read(): Promise<UpdateNotifierState | null | undefined>;
	write(state: UpdateNotifierState): Promise<void>;
}

/**
 * Cache configuration for the update notifier extension.
 *
 * Wraps a {@link UpdateNotifierCacheAdapter} with cache-specific settings.
 */
export interface UpdateNotifierCacheConfig {
	/**
	 * Persistence adapter for reading and writing notifier state.
	 *
	 * When omitted, the built-in `@crustjs/store` persistence is used, so
	 * `intervalMs` can be tuned without reimplementing storage.
	 */
	adapter?: UpdateNotifierCacheAdapter | undefined;

	/**
	 * Minimum interval in milliseconds between network update checks.
	 *
	 * Cached results are reused until this interval elapses.
	 *
	 * @default 86_400_000 (24 hours)
	 */
	intervalMs?: number | undefined;
}

interface UpdateNotifierBaseOptions {
	/**
	 * Override the current version of the CLI package.
	 *
	 * @default The root command's `meta.version`
	 */
	currentVersion?: string | undefined;

	/**
	 * The npm package name to check for updates.
	 */
	packageName: string;

	/**
	 * Timeout in milliseconds for the version lookup: the registry request or `latestVersion`.
	 *
	 * If the check does not complete within this duration, it is silently
	 * aborted and treated as a soft failure. This timeout does not bound cache
	 * operations or the entire postRun hook.
	 *
	 * @default 5_000 (5 seconds)
	 */
	timeoutMs?: number | undefined;

	/**
	 * Custom npm registry URL to query for the latest version.
	 *
	 * @default "https://registry.npmjs.org"
	 */
	registryUrl?: string | undefined;

	/**
	 * Looks up the latest version instead of the npm registry, for a registry the user
	 * configured or a source that is not npm. Called only when a check runs; `signal`
	 * aborts after `timeoutMs` or when the invocation is cancelled, and the check stops
	 * waiting then. A missing or empty version, or a throw, is a failed check.
	 */
	latestVersion?:
		| ((signal: AbortSignal) => string | undefined | Promise<string | undefined>)
		| undefined;

	/**
	 * Upgrade command shown in the notice.
	 *
	 * Pass a string for a fixed command, a callback to build one from the
	 * package name and detected package manager, or a scope to generate the
	 * package manager's standard local/global command. When omitted, the notice
	 * does not suggest a command. Callbacks and package-manager detection run
	 * only when a notice is shown.
	 */
	updateCommand?: string | UpdateCommandResolver | { scope: "global" | "local" } | undefined;

	/**
	 * Documentation URL shown after the update notice.
	 */
	updateDocsUrl?: string | undefined;

	/**
	 * Cache configuration for cross-run persistence.
	 *
	 * By default, notifier state is persisted in the platform-standard state
	 * directory for {@link packageName}. Set to `false` to disable persistence,
	 * provide `intervalMs` alone to tune the built-in cache interval, or
	 * provide a custom adapter to control storage.
	 */
	cache?: false | UpdateNotifierCacheConfig | undefined;
}

/**
 * Configuration options for the update notifier extension. `registryUrl` or
 * `latestVersion` picks where the latest version comes from, never both.
 */
export type UpdateNotifierOptions = UpdateNotifierBaseOptions &
	({ latestVersion?: undefined } | { registryUrl?: undefined });

/** Default check interval: 24 hours. */
const DEFAULT_INTERVAL_MS = 86_400_000;

/** Default network timeout: 5 seconds. */
const DEFAULT_TIMEOUT_MS = 5000;

/** Default npm registry URL. */
const DEFAULT_REGISTRY_URL = "https://registry.npmjs.org";

/** CI runs, redirected stderr, and the user's opt-out skip the check entirely. */
function isUpdateCheckSuppressed(stderr: OutputStream): boolean {
	if (process.env.NO_UPDATE_NOTIFIER || !stderr.isTTY) {
		return true;
	}
	return isCI();
}

const UPDATE_NOTIFIER = "crust:update-notifier";
type UpdateNotifierRegistration<K extends RootMetaKey> = NamedRootExtension<
	typeof UPDATE_NOTIFIER,
	[],
	NoKeys,
	K
>;

/** An explicit `currentVersion` supplies the version; omitting it requires root metadata. */
export interface UpdateNotifierExtension {
	(options: UpdateNotifierOptions & { currentVersion: string }): UpdateNotifierRegistration<never>;
	(options: UpdateNotifierOptions): UpdateNotifierRegistration<"version">;
	readonly id: typeof UPDATE_NOTIFIER;
}

// The builder requires no metadata so one factory serves both overloads; the
// `UpdateNotifierExtension` annotation narrows omitted versions to require root `version`.
/**
 * After success, check for a newer version and notify once per version on stderr.
 * Skips CI, non-terminals and NO_UPDATE_NOTIFIER. The hook awaits cache access and
 * the lookup; only the lookup has a timeout. Failures never fail the command.
 */
export const updateNotifier: UpdateNotifierExtension = /* @__PURE__ */ (() =>
	defineExtension(UPDATE_NOTIFIER, { scope: "root" }).factory(
		(extension, options: UpdateNotifierOptions) => {
			const {
				currentVersion,
				packageName,
				timeoutMs = DEFAULT_TIMEOUT_MS,
				registryUrl = DEFAULT_REGISTRY_URL,
				latestVersion,
				updateCommand,
				updateDocsUrl,
				cache,
			} = options;
			const intervalMs = (cache === false ? undefined : cache?.intervalMs) ?? DEFAULT_INTERVAL_MS;

			return extension.postRun(async (context, outcome) => {
				if (outcome.status !== "completed") {
					return;
				}

				try {
					if (isUpdateCheckSuppressed(context.stderr)) {
						return;
					}
					// oxlint-disable-next-line typescript/no-non-null-assertion -- one `.factory()` callback returns one Extension type, so it cannot return an Extension that requires root `version` metadata when `currentVersion` is omitted and one that does not when it is given (that union is not assignable to the explicit-version overload); the `UpdateNotifierExtension` overloads guarantee root `version` whenever `currentVersion` is omitted, the only path that reads it.
					const resolvedCurrentVersion = currentVersion ?? context.rootCommand.meta.version!;
					// The registry check, cache, and notice (with @crustjs/style) load only when a check runs.
					const { runUpdateCheck } = await import("./update-notifier-check.ts");
					await runUpdateCheck({
						currentVersion: resolvedCurrentVersion,
						packageName,
						timeoutMs,
						registryUrl,
						latestVersion,
						intervalMs,
						updateCommand,
						updateDocsUrl,
						cache,
						stderr: context.stderr,
						signal: context.signal,
					});
				} catch {
					// A check chunk that fails to load (e.g. replaced by an upgrade mid-run) must not fail the completed command.
				}
			});
		},
	))();
