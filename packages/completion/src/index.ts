import { CrustError, defineCommand, defineExtension } from "@crustjs/core";
import type {
	AnyCommandDefinition,
	ArgDef,
	CommandDefinition,
	CommandShape,
	CommandSnapshot,
	Extension,
	ExtensionFactory,
	FlagDef,
	NoKeys,
	OwnedKeyCheckContext,
} from "@crustjs/core";
import { builtEntryName } from "@crustjs/core/tooling";

import type { Completer } from "./complete.ts";
import { prepareRender } from "./prepare.ts";
import { renderBash } from "./templates/bash.ts";
import { renderFish } from "./templates/fish.ts";
import { renderPowerShell } from "./templates/powershell.ts";
import { renderZsh } from "./templates/zsh.ts";
import { textOutput } from "./text-output.ts";

export type { Completer } from "./complete.ts";

const COMPLETE_COMMAND = "__complete";

declare module "@crustjs/core" {
	interface ArgExtras {
		/**
		 * Live completion values, read only by `completion()`: the generated scripts call the
		 * CLI's hidden `__complete` command, which calls this with the word being completed.
		 */
		complete?: Completer | undefined;
	}
	interface ValueFlagExtras {
		/**
		 * Live completion values for a flag that takes a value, read only by `completion()`: the
		 * generated scripts call the CLI's hidden `__complete` command, which calls this with the
		 * word being completed.
		 */
		complete?: Completer | undefined;
	}
}

// File naming and writing load on first use (see render.ts). The templates are imported
// statically above for the exported renderers; a built CLI starts no slower for it.
const loadRenderer = () => import("./render.ts");

/** The shells `completion()` generates scripts for. */
export type CompletionShell = "bash" | "zsh" | "fish" | "powershell";

const SUPPORTED_SHELLS = [
	"bash",
	"zsh",
	"fish",
	"powershell",
] as const satisfies ReadonlyArray<CompletionShell>;

/** Options for the completion Extension. */
export interface CompletionOptions {
	/**
	 * Subcommand name. Override only if the default conflicts with an existing user-defined command.
	 * A literal name keeps the host's command tree type-checked; a dynamic `string` opens it.
	 *
	 * @default "completion"
	 */
	command?: string | undefined;
	/**
	 * Free-form version string embedded in generated script headers. The
	 * walker does not parse it.
	 *
	 * @default The root command's `meta.version`
	 */
	version?: string | undefined;
}

/** Render inputs shared by the pure shell renderers. */
export type CompletionRenderOptions = Pick<CompletionOptions, "version">;

const SHELL_ARG_DESCRIPTION = "Shell to generate completion for";
const OUTPUT_DIR_DESCRIPTION =
	"Write all supported shells' scripts into this directory instead of printing to stdout";

/**
 * The contributed `completion <shell>` command, spelled out because the exported
 * factory needs a declared type: a closed name keeps the host's command tree
 * precise after `.extend()`.
 */
export type CompletionCommandDefinition<Name extends string = "completion"> = CommandDefinition<
	Name,
	readonly [],
	CommandShape<
		readonly [
			{
				readonly name: "shell";
				readonly type: "string";
				readonly required: true;
				readonly description: typeof SHELL_ARG_DESCRIPTION;
				readonly choices: readonly ["bash", "zsh", "fish", "powershell"];
			},
		],
		{
			readonly "output-dir": {
				readonly type: "path";
				readonly description: typeof OUTPUT_DIR_DESCRIPTION;
			};
		},
		NoKeys,
		string | undefined,
		NoKeys
	>
>;

/** The hidden `__complete <address> [word]` command the generated scripts call. */
export type CompleteCommandDefinition = CommandDefinition<
	typeof COMPLETE_COMMAND,
	readonly [],
	CommandShape<
		readonly [
			{ readonly name: "address"; readonly type: "string"; readonly required: true },
			{ readonly name: "word"; readonly type: "string" },
		],
		NoKeys,
		NoKeys,
		void,
		NoKeys
	>
>;

type OpenCommands = ReadonlyArray<AnyCommandDefinition>;

// A non-literal name cannot be keyed statically, so it keeps the open command namespace.
type CompletionCommands<Name extends string> = string extends Name
	? OpenCommands
	: readonly [CompletionCommandDefinition<Name>, CompleteCommandDefinition];

/**
 * {@link completion}'s signature: a `command` that is always present flows into the host's
 * command tree, an absent one is `completion`, and a possibly absent one stays open. Each
 * shape has a variant for an explicit `version`; without one the root needs a `version`.
 */
export interface CompletionExtension {
	<const Name extends string>(
		options: CompletionOptions & { command: Name; version: string },
	): Extension<NoKeys, [], NoKeys, CompletionCommands<Name>>;
	<const Name extends string>(
		options: CompletionOptions & { command: Name },
	): Extension<NoKeys, [], NoKeys, CompletionCommands<Name>, "version">;
	(
		options: CompletionOptions & { command?: undefined; version: string },
	): Extension<
		NoKeys,
		[],
		NoKeys,
		readonly [CompletionCommandDefinition, CompleteCommandDefinition]
	>;
	(
		options?: CompletionOptions & { command?: undefined },
	): Extension<
		NoKeys,
		[],
		NoKeys,
		readonly [CompletionCommandDefinition, CompleteCommandDefinition],
		"version"
	>;
	// Omitted `Commands` is the open command namespace.
	(options: CompletionOptions & { version: string }): Extension<NoKeys, [], NoKeys>;
	(options?: CompletionOptions): Extension<NoKeys, [], NoKeys, OpenCommands, "version">;
	readonly id: string;
}

// Each exported renderer references only its own shell's template, so a CLI that renders one
// shell bundles one template.
function renderShellCompletion(
	render: typeof renderBash,
	root: CommandSnapshot,
	options: CompletionRenderOptions = {},
): string {
	const { spec, binName, version, command } = prepareRender(root, options);
	return render(spec, binName, version, command);
}

/** Render a bash completion script from a prepared root Command Snapshot. */
export async function renderBashCompletion(
	root: CommandSnapshot,
	options?: CompletionRenderOptions,
): Promise<string> {
	return renderShellCompletion(renderBash, root, options);
}

/** Render a zsh completion script from a prepared root Command Snapshot. */
export async function renderZshCompletion(
	root: CommandSnapshot,
	options?: CompletionRenderOptions,
): Promise<string> {
	return renderShellCompletion(renderZsh, root, options);
}

/** Render a fish completion script from a prepared root Command Snapshot. */
export async function renderFishCompletion(
	root: CommandSnapshot,
	options?: CompletionRenderOptions,
): Promise<string> {
	return renderShellCompletion(renderFish, root, options);
}

/** Render a PowerShell completion script from a prepared root Command Snapshot. */
export async function renderPowerShellCompletion(
	root: CommandSnapshot,
	options?: CompletionRenderOptions,
): Promise<string> {
	return renderShellCompletion(renderPowerShell, root, options);
}

function validateCompleteArg({
	definition,
	name,
	commandPath,
}: OwnedKeyCheckContext<ArgDef>): void {
	if (typeof definition.complete !== "function") {
		throw new CrustError(
			"DEFINITION",
			`Argument "<${name}>" of command "${commandPath}" must set "complete" to a function`,
			{ subject: "argument", name, reason: "invalid-owned-key" },
		);
	}
}

function validateCompleteFlag({
	definition,
	name,
	commandPath,
}: OwnedKeyCheckContext<FlagDef>): void {
	if (
		definition.type === "boolean" ||
		definition.type === "count" ||
		definition.type === "exclusive"
	) {
		throw new CrustError(
			"DEFINITION",
			`Flag "--${name}" of command "${commandPath}" cannot use "complete": "${definition.type}" flags do not take a value`,
			{ subject: "flag", name, reason: "invalid-owned-key" },
		);
	}
	if (typeof definition.complete !== "function") {
		throw new CrustError(
			"DEFINITION",
			`Flag "--${name}" of command "${commandPath}" must set "complete" to a function`,
			{ subject: "flag", name, reason: "invalid-owned-key" },
		);
	}
}

const completionFactory: ExtensionFactory<
	[options?: CompletionOptions],
	NoKeys,
	[],
	NoKeys,
	readonly [CompletionCommandDefinition<string>, CompleteCommandDefinition]
> = /* @__PURE__ */ (() =>
	defineExtension("crust:completion")
		.owns(
			// A conditional the bundler folds, so a Crust-built bundle drops the checks it never runs.
			typeof __CRUST_BUILT__ !== "undefined"
				? {}
				: { args: { complete: validateCompleteArg }, flags: { complete: validateCompleteFlag } },
		)
		.factory((extension, options = {}) => {
			const subcommandName = options.command ?? "completion";

			const completionCommand = defineCommand(
				subcommandName,
				{ description: "Generate shell tab-completion scripts" },
				(cmd) =>
					cmd
						.args({
							name: "shell",
							type: "string",
							required: true,
							description: SHELL_ARG_DESCRIPTION,
							choices: SUPPORTED_SHELLS,
						})
						.flags({
							"output-dir": {
								type: "path",
								description: OUTPUT_DIR_DESCRIPTION,
							},
						})
						.output(textOutput)
						.action(async (context) => {
							const renderer = await loadRenderer();
							const file = renderer.completionFile(
								() => context.rootCommand,
								options,
								builtEntryName(context),
							);
							const outputDir = context.flags["output-dir"];
							if (outputDir === undefined) {
								const script = file(context.args.shell).content;
								context.stdout(script);
								return script;
							}

							// File path: write **all** supported shells. This matches
							// the packaging-time use case — distributors generate every
							// supported file in one invocation regardless of which
							// shell they nominally requested.
							await renderer.writeCompletionFiles(outputDir, SUPPORTED_SHELLS.map(file));
							return undefined;
						}),
			);

			const completeCommand = defineCommand(
				COMPLETE_COMMAND,
				{ description: "Print the values of a complete function, one per line", hidden: true },
				(cmd) =>
					cmd
						.args(
							{ name: "address", type: "string", required: true },
							{ name: "word", type: "string" },
						)
						.action(async ({ args, rootCommand, stdout }) => {
							const { completerAt } = await import("./completer-at.ts");
							const completer = completerAt(rootCommand, args.address);
							// The scripts read one value per line and fish reads a tab as the start of a
							// description, so a value with either is left out.
							for (const value of (await completer?.(args.word ?? "")) ?? []) {
								if (!/[\r\n\t]/.test(value)) {
									stdout(value);
								}
							}
						}),
			);

			const withCommands = extension
				.add(completionCommand, completeCommand)
				.sections((snapshot) => {
					// The line a user adds for each shell, as kubectl's and cobra's completion help print it.
					const run = `${snapshot.meta.name} ${subcommandName}`;
					return [
						{
							command: [subcommandName],
							title: "Setup",
							// Lines to copy, which a man page or Markdown would otherwise reflow.
							literal: true,
							body: [
								"# bash, in ~/.bashrc",
								`source <(${run} bash)`,
								"# zsh, in ~/.zshrc after compinit",
								`source <(${run} zsh)`,
								// fish reads config.fish for `fish -c` too; only an interactive shell completes.
								"# fish, in ~/.config/fish/config.fish",
								`status --is-interactive; and ${run} fish | source`,
								"# PowerShell, in $PROFILE",
								`${run} powershell | Out-String | Invoke-Expression`,
							].join("\n"),
						},
					];
				});
			// `crust build` runs build hooks from source; the `typeof` test lets a Crust-built
			// bundle fold this and drop the hook.
			return typeof __CRUST_BUILT__ !== "undefined"
				? withCommands
				: withCommands.build(async ({ snapshot }) => {
						const file = (await loadRenderer()).completionFile(() => snapshot, options);
						return SUPPORTED_SHELLS.map((shell) => {
							const { path, content } = file(shell);
							return { path: `completions/${path}`, content };
						});
					});
		}))();

/**
 * Build an Extension that contributes a `completion <shell>` command
 * which emits a tab-completion script for bash, zsh, fish, or PowerShell.
 *
 * **Strategy: static, with live values on request.** The action walks the
 * final root snapshot, so registration order is irrelevant — any commands
 * or recursive flags added by other Extensions are visible by the time we
 * generate the script. The walker projects Core's documentation model to a
 * small completion model; per-shell renderers turn that into a
 * self-contained script. Only an argument or flag with a `complete` function,
 * or with `choices` the scripts cannot hold as written, calls back into the
 * CLI: the script runs the hidden `__complete` command, which prints the
 * function's values or the choices.
 *
 * **Print vs `--output-dir`.**
 * - With no `--output-dir`: print the script for the requested `<shell>`
 *   to stdout (the install pattern is
 *   `mycli completion bash > ~/.local/share/...`).
 * - With `--output-dir <path>`: write **all** supported shells' files
 *   into the directory using the canonical per-shell filename
 *   (`<bin>` for bash, `_<bin>` for zsh, `<bin>.fish` for fish,
 *   `<bin>.ps1` for PowerShell). This is the artifact-generation path used
 *   by Homebrew, Nix, and similar distribution channels — distributors run
 *   it once at packaging time and the resulting files become drop-ins.
 *
 * **Build hook.** Returns the same four files under `completions/`; `crust build`
 * writes them to `.crust/artifacts/completions/` and copies that directory into
 * the root package and each platform package's `bin/`. Scripts target the
 * root command name as the installed binary.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory names its command `options.command ?? "completion"` and reads root `version` metadata only without `options.version`, as the literal and default overloads state; the dynamic-name overloads leave the commands open.
export const completion = completionFactory as CompletionExtension;
