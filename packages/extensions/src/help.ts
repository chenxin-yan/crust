import { CrustError, defineCommand, defineExtension } from "@crustjs/core";
import type {
	CommandDefinition,
	CommandShape,
	CommandSnapshot,
	Extension,
	ExtensionContext,
	ExtensionFactory,
	NoKeys,
} from "@crustjs/core";

import { withTypedColorFlag } from "./no-color.ts";
import { textOutput } from "./text-output.ts";

// A constant, not `help.id`: code that only renders must not keep the Extension's definition in a bundle.
const HELP = "crust:help";

/** Options for {@link renderHelp}. */
export interface RenderHelpOptions {
	/** Terminal width that descriptions wrap to; they do not wrap when absent. */
	readonly columns?: number | undefined;
	/**
	 * The stream the help is written to, such as `process.stderr` or an invocation's `stdout`: its
	 * `isTTY` decides whether the text goes to a terminal, in place of `process.stdout`'s, and only
	 * `true` counts. The color environment variables, such as `FORCE_COLOR`, still apply.
	 */
	readonly output?: { readonly isTTY?: boolean | undefined } | undefined;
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
	// A given stream that reports no `isTTY`, as a redirected Node.js stream does, is no terminal.
	return renderHelpText(
		command,
		path,
		HELP,
		options?.columns,
		output === undefined ? undefined : output.isTTY === true,
	);
}

const helpFlags = {
	help: { type: "boolean", short: "h", description: "Show help" },
} as const;

/** Help styled and wrapped for `stdout`, the stream it is about to be written to. */
async function renderHelpFor(
	stdout: ExtensionContext["stdout"],
	command: CommandSnapshot,
	path: ReadonlyArray<string>,
): Promise<string> {
	const { renderHelpText } = await import("./help-render.ts");
	return renderHelpText(command, path, HELP, stdout.columns, stdout.isTTY);
}

async function showHelp(context: ExtensionContext): Promise<void> {
	context.stdout(await renderHelpFor(context.stdout, context.command, context.commandPath));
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

/** Options for {@link help}. */
export interface HelpOptions {
	/**
	 * Add a `help [command...]` command: `app help db migrate` prints what
	 * `app db migrate --help` prints. Off by default, because in an application without
	 * subcommands it would take the root command's first argument.
	 */
	readonly command?: boolean | undefined;
}

/**
 * Adds `-h` / `--help` to every command, prints a command's help when it has no
 * action, and prints the help of the command a mistyped flag was given to when
 * the command line also gave `-h` or `--help`, keeping the usage-error exit code.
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
> = /* @__PURE__ */ defineExtension(HELP).factory((extension, options = {}) => {
	const shown = extension
		.flags(helpFlags)
		.handle("help", showHelp, { eager: true })
		.noAction(showHelp)
		.onError((error, context) => {
			// The source too: a `help` an Extension bound is not one the person typed.
			if (
				!(error instanceof CrustError) ||
				error.code !== "PARSE" ||
				context.flags.help !== true ||
				context.sources.flags.help !== "argv"
			) {
				return undefined;
			}
			return () => withTypedColorFlag(context, () => showHelp(context));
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
					const text = await renderHelpFor(stdout, command, [rootCommand.meta.name, ...path]);
					stdout(text);
					return text;
				}),
		),
	);
});

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory adds the `help` command exactly when `options.command` is `true`, as the two overloads state.
export const help = helpFactory as HelpExtension;
