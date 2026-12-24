import { defineExtension } from "../api/extension.ts";
import type { NamedRootExtension, RootMetaKey, ExtensionContext } from "../api/extension.ts";

export type VersionValue = string | (() => string);

export interface VersionOptions {
	/**
	 * Output format. `"plain"` prints the bare version (script-friendly:
	 * `$(cli --version)`); a function receives the resolved version and the
	 * extension context and returns the line to print.
	 *
	 * @default `${rootName} v${version}`
	 */
	readonly format?:
		| ("plain" | ((version: string, context: ExtensionContext) => string))
		| undefined;
	/**
	 * Short spelling of `--version`: `"V"` where the application uses `-v` for
	 * something else, such as `--verbose`, or `false` for none.
	 *
	 * @default "v"
	 */
	readonly short?: "v" | "V" | false | undefined;
}

const versionFlag = {
	type: "boolean",
	description: "Show version number",
} as const;

type VersionFlags = { readonly version: typeof versionFlag & { readonly short?: "v" | "V" } };

const VERSION = "crust:version";
type VersionRegistration<K extends RootMetaKey> = NamedRootExtension<
	typeof VERSION,
	[],
	{ local: VersionFlags },
	K
>;

/** Explicit values supply their own version; omitted values require root metadata. */
export interface VersionExtension {
	(value: VersionValue, options?: VersionOptions): VersionRegistration<never>;
	(value?: VersionValue, options?: VersionOptions): VersionRegistration<"version">;
	readonly id: typeof VERSION;
}

// The builder requires no metadata so one factory serves both overloads; the
// `VersionExtension` annotation narrows omitted values to require root `version`.
export const version: VersionExtension = /* @__PURE__ */ (() =>
	defineExtension(VERSION, { scope: "root" }).factory(
		(extension, value?: VersionValue, options: VersionOptions = {}) => {
			const { format, short = "v" } = options;
			const flags: VersionFlags = { version: short ? { ...versionFlag, short } : versionFlag };
			return extension.flags(flags).handle(
				"version",
				(context) => {
					const resolvedVersion =
						// oxlint-disable-next-line typescript/no-non-null-assertion -- one `.factory()` callback returns one Extension type, so it cannot return an Extension that requires root `version` metadata when `value` is omitted and one that does not when it is given (that union is not assignable to the explicit-value overload); the `VersionExtension` overloads guarantee root `version` whenever `value` is omitted, the only path that reads it.
						typeof value === "function" ? value() : (value ?? context.rootCommand.meta.version!);
					const line =
						format === "plain"
							? resolvedVersion
							: format
								? format(resolvedVersion, context)
								: `${context.rootCommand.meta.name} v${resolvedVersion}`;
					context.stdout(line);
				},
				{ eager: true },
			);
		},
	))();
