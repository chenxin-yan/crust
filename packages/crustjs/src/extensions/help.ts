import type { StyleOptions } from "@crustjs/style";

import { defineExtension } from "../api/extension.ts";
import type { Extension, ExtensionContext } from "../api/extension.ts";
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

const createCommand: unique symbol = /* @__PURE__ */ Symbol("crust.helpCommand");

/** The built-in command contribution accepted by {@link help}. */
export interface HelpCommand {
	readonly [createCommand]: () => HelpCommandDefinition;
}

/** Pass to `help({ command: helpCommand })` to add `help [command...]` alongside `--help`. */
export const helpCommand: HelpCommand = /* @__PURE__ */ (() => ({
	[createCommand]: createHelpCommand,
}))();

function createHelpCommand(): HelpCommandDefinition {
	return defineCommand("help", { description: "Show help for a command" }, (cmd) =>
		cmd
			.args({
				name: "command",
				type: "string",
				variadic: true,
				description: COMMAND_ARG_DESCRIPTION,
			})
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

export interface HelpOptions {
	/** Pass {@link helpCommand} to also register the `help` command. */
	readonly command?: HelpCommand | undefined;
	/**
	 * After an unknown command, print the error, a blank line, and the help of the command the
	 * word was given to, all to stderr, in place of the error alone. A selected Renderer with an
	 * `error` member prints the error instead.
	 *
	 * @default false
	 */
	readonly onUnknownCommand?: boolean | undefined;
}

const base = /* @__PURE__ */ defineExtension(HELP);

function configureHelp(extension: typeof base, options: HelpOptions = {}) {
	const shown = extension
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
	return options.command ? shown.add(options.command[createCommand]()) : shown;
}

type HelpResult<Commands extends ReadonlyArray<HelpCommandDefinition>> = Extension<
	NoKeys,
	[],
	{ global: typeof helpFlags },
	Commands,
	never,
	NoKeys,
	NoKeys,
	typeof HELP
>;

export interface HelpExtension {
	// Without strictNullChecks, undefined also matches the contribution overload.
	(options: HelpOptions & { command: undefined }): HelpResult<[]>;
	(options: HelpOptions & { command: HelpCommand }): HelpResult<readonly [HelpCommandDefinition]>;
	(options?: HelpOptions): HelpResult<[]>;
	readonly id: typeof HELP;
}

const helpFactory = /* @__PURE__ */ base.factory(configureHelp);

/**
 * Adds `-h` / `--help` to every command, prints a command's help when it has no
 * action, and prints the help of the command a mistyped flag was given to when
 * the command line also gave `-h` or `--help`, keeping the usage-error exit code.
 * With `onUnknownCommand`, an unknown command prints its error and the help to stderr.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only a guaranteed contribution adds a statically callable command.
export const help = helpFactory as HelpExtension;
