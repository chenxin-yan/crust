import type { JsonObject } from "@crustjs/utils/json";

import { defineExtension } from "../api/extension.ts";
import type { NamedRootExtension, ExtensionFactory } from "../api/extension.ts";
import type { CommandInputSchema } from "../command/command-input.ts";
import { defineCommand } from "../command/crust.ts";
import type { AnyCommandDefinition, CommandDefinition } from "../command/crust.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import type { CommandShape } from "../command/typed-run.ts";
import { declareResult } from "../parsing/schema.ts";
import type { NoKeys } from "../types.ts";

// A constant, not `schema.id`: code that only renders must not keep the Extension's definition in a bundle.
const SCHEMA = "crust:schema";

/** What `schema [path...]` prints for one command, and returns as its result. */
export interface CommandSchema {
	/** JSON Schema of the command's arguments and flags as one flat object (`commandInputSchema`). */
	readonly input: CommandInputSchema;
	/** Draft 2020-12 JSON Schema of the result; absent without a convertible `.result()` schema. */
	readonly output?: Readonly<JsonObject>;
}

const PATH_ARG_DESCRIPTION = "Command path, e.g. `remote add`; omit for the root command";

const llmsFlags = {
	llms: {
		type: "boolean",
		description: "Print a Markdown index of all commands for LLMs",
	},
} as const;

/** The contributed `schema [path...]` command, spelled out because the exported factory needs a declared type. */
type SchemaCommandDefinition<Name extends string = "schema"> = CommandDefinition<
	Name,
	readonly [],
	CommandShape<
		readonly [
			{
				readonly name: "path";
				readonly type: "string";
				readonly variadic: true;
				readonly description: typeof PATH_ARG_DESCRIPTION;
			},
		],
		NoKeys,
		NoKeys,
		CommandSchema,
		NoKeys
	>
>;

export interface SchemaOptions {
	/**
	 * Command name. Override only if `schema` conflicts with a command of the application.
	 * A literal name keeps the host's command tree type-checked; a dynamic `string` opens it.
	 *
	 * @default "schema"
	 */
	readonly commandName?: string | undefined;
}

/**
 * {@link schema}'s signature: a `commandName` that is always present flows into the host's
 * command tree, an absent one is `schema`, and a possibly absent one stays open.
 */
export interface SchemaExtension {
	<const Name extends string>(
		options: SchemaOptions & { commandName: Name },
	): string extends Name
		? NamedRootExtension<
				typeof SCHEMA,
				ReadonlyArray<AnyCommandDefinition>,
				{ local: typeof llmsFlags }
			>
		: NamedRootExtension<
				typeof SCHEMA,
				readonly [SchemaCommandDefinition<Name>],
				{ local: typeof llmsFlags }
			>;
	(
		options?: SchemaOptions & { commandName?: undefined },
	): NamedRootExtension<
		typeof SCHEMA,
		readonly [SchemaCommandDefinition],
		{ local: typeof llmsFlags }
	>;
	// Omitted `Commands` is the open command namespace.
	(
		options?: SchemaOptions,
	): NamedRootExtension<
		typeof SCHEMA,
		ReadonlyArray<AnyCommandDefinition>,
		{ local: typeof llmsFlags }
	>;
	readonly id: typeof SCHEMA;
}

/**
 * Render the Markdown index `--llms` prints for `root` and every visible command under it,
 * without running the app. The renderer loads on the first call.
 */
export async function renderCommandIndex(root: CommandSnapshot): Promise<string> {
	return (await import("./schema-render.ts")).renderCommandIndex(root, SCHEMA);
}

const schemaFactory: ExtensionFactory<
	[options?: SchemaOptions],
	NoKeys,
	[],
	{ local: typeof llmsFlags },
	readonly [SchemaCommandDefinition<string>],
	never,
	NoKeys,
	NoKeys,
	typeof SCHEMA,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(SCHEMA, { scope: "root" }).factory((extension, options = {}) =>
		extension
			.flags(llmsFlags)
			.add(
				defineCommand(options.commandName ?? "schema", {
					description: "Print a command's input and output JSON Schema",
				})
					.args({
						name: "path",
						type: "string",
						variadic: true,
						description: PATH_ARG_DESCRIPTION,
					})
					.result(declareResult<CommandSchema>({ type: "object" }))
					.action(async ({ args, rootCommand }) => {
						// The tooling mapping loads only when the command runs.
						const { commandSchema } = await import("./schema-render.ts");
						return commandSchema(rootCommand, args.path);
					})
					.print((result) => JSON.stringify(result)),
			)
			.handle("llms", async ({ rootCommand, stdout }) =>
				stdout(await renderCommandIndex(rootCommand)),
			),
	))();

/**
 * Contributes a `schema [path...]` command (renamed with `commandName`) that prints one line
 * of JSON, `{ input, output? }`, for the command at `path` (the root when omitted), and a
 * root-only `--llms` flag that prints a Markdown index of every visible command, including
 * the documentation sections visible to `schema()` ({@link renderCommandIndex}).
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory names its command `options.commandName ?? "schema"`, as the literal and default overloads state; the dynamic-name overload leaves the commands open.
export const schema = schemaFactory as SchemaExtension;
