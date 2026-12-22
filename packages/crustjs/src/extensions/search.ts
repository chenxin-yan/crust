import type { StandardJSONSchema } from "@crustjs/utils/schema";

import { defineExtension } from "../api/extension.ts";
import type { NamedRootExtension, ExtensionFactory } from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type { CommandDefinition } from "../command/crust.ts";
import { builtEntryName } from "../command/execute-invocation.ts";
import type { CommandShape } from "../command/typed-run.ts";
import { declareResult } from "../parsing/schema.ts";
import type { NoKeys } from "../types.ts";

const SEARCH = "crust:search";

/** One command `search` found, as it prints under `--json` and returns as its result. */
export interface SearchMatch {
	/** The command line without its arguments, e.g. `acme keys rotate`. */
	readonly command: string;
	readonly description?: string;
	/** `false` for a command that only groups subcommands. */
	readonly hasAction: boolean;
}

const MATCHES_JSON_SCHEMA = {
	type: "array",
	items: {
		type: "object",
		properties: {
			command: { type: "string", description: "The command line without its arguments" },
			description: { type: "string" },
			hasAction: {
				type: "boolean",
				description: "false for a command that only groups subcommands",
			},
		},
		required: ["command", "hasAction"],
		additionalProperties: false,
	},
};

// A declaration, not a validator: TypeScript checks that the action below returns matches.
const matchesSchema: StandardJSONSchema<ReadonlyArray<SearchMatch>> =
	/* @__PURE__ */ declareResult(MATCHES_JSON_SCHEMA);

const TASK_ARG_DESCRIPTION = "What you want to do, in words";

/** The contributed `search <task...>` command, spelled out because the exported factory needs a declared type. */
type SearchCommandDefinition<Name extends string = "search"> = CommandDefinition<
	Name,
	readonly [],
	CommandShape<
		readonly [
			{
				readonly name: "task";
				readonly type: "string";
				readonly required: true;
				readonly variadic: true;
				readonly description: typeof TASK_ARG_DESCRIPTION;
			},
		],
		NoKeys,
		NoKeys,
		ReadonlyArray<SearchMatch>,
		NoKeys
	>
>;

export interface SearchOptions {
	/**
	 * Command name. Override only if `search` conflicts with a command of the application.
	 * A literal name keeps the host's command tree type-checked; a dynamic `string` opens it.
	 *
	 * @default "search"
	 */
	readonly commandName?: string | undefined;
}

/**
 * {@link search}'s signature: a `commandName` that is always present flows into the host's
 * command tree, an absent one is `search`, and a possibly absent one stays open.
 */
export interface SearchExtension {
	<const Name extends string>(
		options: SearchOptions & { commandName: Name },
	): string extends Name
		? NamedRootExtension<typeof SEARCH>
		: NamedRootExtension<typeof SEARCH, readonly [SearchCommandDefinition<Name>]>;
	(
		options?: SearchOptions & { commandName?: undefined },
	): NamedRootExtension<typeof SEARCH, readonly [SearchCommandDefinition]>;
	// Omitted `Commands` is the open command namespace.
	(options?: SearchOptions): NamedRootExtension<typeof SEARCH>;
	readonly id: typeof SEARCH;
}

const searchFactory: ExtensionFactory<
	[options?: SearchOptions],
	NoKeys,
	[],
	NoKeys,
	readonly [SearchCommandDefinition<string>],
	never,
	NoKeys,
	NoKeys,
	typeof SEARCH,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(SEARCH, { scope: "root" }).factory((extension, options = {}) => {
		const name = options.commandName ?? "search";
		const runtime = extension
			.sections((root) => [
				{ command: [], title: "Find a command", body: `${root.meta.name} ${name} "<task>"` },
			])
			.add(
				defineCommand(name, {
					description: "Find the commands that best match a task described in words",
				})
					.args({
						name: "task",
						type: "string",
						required: true,
						variadic: true,
						description: TASK_ARG_DESCRIPTION,
					})
					.result(matchesSchema)
					.action(async (context) => {
						// The index loads only when the command runs.
						const { searchCommands } = await import("./search-render.ts");
						return searchCommands(context, context.args.task.join(" "), builtEntryName(context));
					})
					.print(async (matches, { args }) => {
						const { formatMatches } = await import("./search-render.ts");
						return formatMatches(matches, args.task.join(" "));
					}),
			);
		return typeof __CRUST_BUILT__ !== "undefined" || typeof __CRUST_ENTRY__ === "undefined"
			? runtime
			: runtime.build(async ({ snapshot }) => {
					const { buildSearchCatalog } = await import("./search-catalog.ts");
					return buildSearchCatalog(snapshot);
				});
	}))();

/**
 * Contributes a `search <task...>` command (renamed with `commandName`) that finds the five
 * visible commands, groups and Extension commands included, that best match a task
 * described in words, prints them one per line, and returns them as its result. Adds a
 * "Find a command" section to the root command's documentation.
 *
 * @see https://crustjs.com/docs/modules/extensions/search
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an overloaded declaration is checked only for overlap with its implementation, so a wrong overload compiles there as it does here; the factory names its command `options.commandName ?? "search"`, as the literal and default overloads state; the dynamic-name overload leaves the commands open.
export const search = searchFactory as SearchExtension;
