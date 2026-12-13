import type { StyleOptions } from "@crustjs/style";

import { defineExtension } from "../api/extension.ts";
import type { Extension, ExtensionContext, ExtensionFactory } from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type { CommandDefinition } from "../command/crust.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import type { CommandShape } from "../command/typed-run.ts";
import { CrustError } from "../errors.ts";
import type { NoKeys } from "../types.ts";
import { textOutput } from "./text-output.ts";

// A constant, not `help.id`: code that only renders must not keep the Extension's definition in a bundle.
const HELP = "crust:help";

export interface RenderHelpOptions {
	/** Terminal width that descriptions wrap to; without it, `output.columns`, else they do not wrap. */
	readonly columns?: number | undefined;
	/**
	 * The stream the help is written to, such as `process.stderr` or an invocation's `stdout`: its
	 * `isTTY` decides whether the text goes to a terminal, in place of `process.stdout`'s, and only
	 * `true` counts. The color environment variables, such as `FORCE_COLOR`, still apply.
	 */
	readonly output?:
		| (NonNullable<StyleOptions["output"]> & { readonly columns?: number | undefined })
		| undefined;
}

/**
 * Render help text for a Command Snapshot without running the app. The renderer
 * and `@crustjs/style` load on the first call, so CLIs that never print help
 * never pay for them at startup.
 */
export async function renderHelp(
	command: CommandSnapshot,
	path?: ReadonlyArray<string>,
	options?: RenderHelpOptions,
): Promise<string> {
	const { renderHelpText } = await import("./help-render.ts");
	const output = options?.output;
	return renderHelpText(command, path, HELP, options?.columns ?? output?.columns, output);
}

const helpFlags = {
	help: { type: "boolean", short: "h", description: "Show help" },
} as const;

async function showHelp(context: ExtensionContext): Promise<void> {
	context.stdout(
		await renderHelp(context.command, context.commandPath, { output: context.stdout }),
	);
}

const COMMAND_ARG_DESCRIPTION = "Command path, e.g. `remote add`; omit for the root command";

/** The `help [command...]` command, spelled out because the exported factory needs a declared type. */
type HelpCommandDefinition = CommandDefinition<
	"help",
	readonly [],
	CommandShape<
		readonly [
			{
				readonly name: "command";
				readonly type: "string";
				readonly variadic: true;
				readonly description: typeof COMMAND_ARG_DESCRIPTION;
			},
		],
		NoKeys,
		NoKeys,
		string | undefined,
		NoKeys
	>
>;

export interface HelpOptions {
	/**
	 * Add a `help [command...]` command: `app help db migrate` prints what
	 * `app db migrate --help` prints. Off by default, because in an application without
	 * subcommands it would take the root command's first argument.
	 */
	readonly command?: boolean | undefined;
	/**
	 * After an unknown command, print the error, a blank line, and the help of the command the
	 * word was given to, all to stderr, in place of the error alone. A selected Renderer with an
	 * `error` member prints the error instead.
	 *
	 * @default false
	 */
	readonly onUnknownCommand?: boolean | undefined;
}

/**
 * Adds `-h` / `--help` to every command, prints a command's help when it has no
 * action, and prints the help of the command a mistyped flag was given to when
 * the command line also gave `-h` or `--help`, keeping the usage-error exit code.
 * With `onUnknownCommand`, an unknown command prints its error and the help to stderr.
 */
export interface HelpExtension {
	(
		options: HelpOptions & { readonly command: true },
	): Extension<NoKeys, [], typeof helpFlags, readonly [HelpCommandDefinition]>;
	(
		options?: HelpOptions & { readonly command?: false | undefined },
	): Extension<NoKeys, [], typeof helpFlags, []>;
	readonly id: string;
}

const helpFactory: ExtensionFactory<
	[options?: HelpOptions],
	NoKeys,
	[],
	typeof helpFlags,
	ReadonlyArray<HelpCommandDefinition>
> = /* @__PURE__ */ (() =>
	defineExtension(HELP).factory((extension, options = {}) => {
		const shown = extension
			.flags(helpFlags)
			.handle("help", showHelp, { eager: true })
			.noAction(showHelp)
			.onError((error, context) => {
				if (!(error instanceof CrustError)) {
					return undefined;
				}
				if (error.is("COMMAND_NOT_FOUND")) {
					const { parentCommand, commandPath } = error.details;
					// Read when it prints: every onError hook, such as a suggestion's, has added to the message.
					return options.onUnknownCommand
						? async () =>
								context.stderr(
									`Error: ${error.message}\n\n${await renderHelp(parentCommand, commandPath, { output: context.stderr })}`,
								)
						: undefined;
				}
				// The source too: a `help` an Extension bound is not one the person typed.
				if (
					error.code !== "PARSE" ||
					context.flags.help !== true ||
					context.sources.flags.help !== "argv"
				) {
					return undefined;
				}
				return () => showHelp(context);
			});
		if (options.command !== true) {
			return shown;
		}
		return shown.add(
			defineCommand("help", { description: "Show help for a command" }, (cmd) =>
				cmd
					.args({
						name: "command",
						type: "string",
						variadic: true,
						description: COMMAND_ARG_DESCRIPTION,
					})
					.output(textOutput)
					.action(async ({ args, rootCommand, stdout }) => {
						const { resolveCommand } = await import("./resolve-command.ts");
						const { command, path } = resolveCommand(rootCommand, args.command);
						const text = await renderHelp(command, [rootCommand.meta.name, ...path], {
							output: stdout,
						});
						stdout(text);
						return text;
					}),
			),
		);
	}))();

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory adds the `help` command exactly when `options.command` is `true`, as the two overloads state.
export const help = helpFactory as HelpExtension;
