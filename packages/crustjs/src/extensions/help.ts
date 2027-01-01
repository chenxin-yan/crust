import type { StyleOptions } from "@crustjs/style";

import { defineExtension } from "../api/extension.ts";
import type { ExtensionContext, NamedRootExtension } from "../api/extension.ts";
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

const HELP_COMMAND = "crust:help-command";
const commandArg = {
	name: "command",
	type: "string",
	variadic: true,
	description: "Command path, e.g. `remote add`; omit for the root command",
} as const;

type HelpCommandDefinition<Name extends string = "help"> = CommandDefinition<
	Name,
	readonly [],
	CommandShape<readonly [typeof commandArg], NoKeys, NoKeys, string | undefined, NoKeys>
>;

export interface HelpCommandOptions {
	/**
	 * Command name. A literal name keeps the host's command tree type-checked; a dynamic `string` opens it.
	 *
	 * @default "help"
	 */
	readonly commandName?: string | undefined;
}

const commandBase = /* @__PURE__ */ defineExtension(HELP_COMMAND, { scope: "root" });

// Overload the function directly: `.factory()` would erase the literal command name.
function createHelpCommand(
	options?: HelpCommandOptions & { commandName?: undefined },
): NamedRootExtension<typeof HELP_COMMAND, readonly [HelpCommandDefinition]>;
function createHelpCommand<const Name extends string>(
	options: HelpCommandOptions & { commandName: Name },
): string extends Name
	? NamedRootExtension<typeof HELP_COMMAND>
	: NamedRootExtension<typeof HELP_COMMAND, readonly [HelpCommandDefinition<Name>]>;
// A possibly absent name also leaves the command namespace open.
function createHelpCommand(options?: HelpCommandOptions): NamedRootExtension<typeof HELP_COMMAND>;
function createHelpCommand(
	options: HelpCommandOptions = {},
): NamedRootExtension<typeof HELP_COMMAND, readonly [HelpCommandDefinition<string>]> {
	return commandBase.add(
		defineCommand(options.commandName ?? "help", { description: "Show help for a command" })
			.args(commandArg)
			.result(textOutput)
			.action(async ({ args, rootCommand, stdout }) => {
				const { resolveCommand } = await import("./resolve-command.ts");
				const { command, path } = resolveCommand(rootCommand, args.command);
				return await renderHelp(command, [rootCommand.meta.name, ...path], {
					output: stdout,
				});
			})
			.print((text) => text),
	);
}

export type HelpCommandExtension = typeof createHelpCommand & { readonly id: typeof HELP_COMMAND };

/**
 * Adds `help [command...]` as a regular command, independently of {@link help}.
 * It prints and returns the same help text as `--help`. Target sections with `only: [help]`,
 * not `only: [helpCommand]`. Use `helpCommand.id` to identify the command in hooks.
 */
export const helpCommand: HelpCommandExtension = /* @__PURE__ */ Object.assign(createHelpCommand, {
	id: HELP_COMMAND,
} as const);

export interface HelpOptions {
	/**
	 * After an unknown command, print the error, a blank line, and the help of the command the
	 * word was given to, all to stderr, in place of the error alone. A selected Renderer with an
	 * `error` member prints the error instead.
	 *
	 * @default false
	 */
	readonly onUnknownCommand?: boolean | undefined;
}

const helpFlags = {
	help: { type: "boolean", short: "h", description: "Show help" },
} as const;

async function showHelp(context: ExtensionContext): Promise<void> {
	context.stdout(
		await renderHelp(context.command, context.commandPath, { output: context.stdout }),
	);
}

const helpBase = /* @__PURE__ */ defineExtension(HELP, { scope: "root" });

function configureHelp(extension: typeof helpBase, options: HelpOptions = {}) {
	return extension
		.globalFlags(helpFlags)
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
				context.input.sources.flags.help !== "argv"
			) {
				return undefined;
			}
			return () => showHelp(context);
		});
}

export interface HelpExtension {
	(options?: HelpOptions): NamedRootExtension<typeof HELP, [], { global: typeof helpFlags }>;
	readonly id: typeof HELP;
}

/**
 * Adds `-h` / `--help` to every command, prints a command's help when it has no
 * action, and prints the help of the command a mistyped flag was given to when
 * the command line also gave `-h` or `--help`, keeping the usage-error exit code.
 * With `onUnknownCommand`, an unknown command prints its error and the help to stderr.
 */
export const help: HelpExtension = /* @__PURE__ */ helpBase.factory(configureHelp);
