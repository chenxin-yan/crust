import type { ContextBag, ContextMap } from "../api/context.ts";
import type { CommandExtras, NoKeys } from "../types.ts";
import type { ApiRequest, GivenJson } from "./api-command.ts";
import type { BodyNamesOf, ParamNamesOf } from "./typed-client.ts";

/**
 * How one operation becomes a command; every field left out (or `undefined`) uses the default.
 * Given for every operation by `.each()`, or for one operationId by `.override()`, whose fields
 * replace the rule's. With a registered spec, an `.override()` entry's input names are checked.
 * The command keys installed packages add (`CommandExtras`, such as `@crustjs/mcp`'s `mcp`) are
 * copied onto the command as given.
 */
export interface OperationOverride<
	Deps extends ContextMap = NoKeys,
	Op = unknown,
> extends CommandExtras {
	/** Leaves the operation out. Default: the operation's `deprecated`. */
	readonly exclude?: boolean | undefined;
	/** A group path as typed on the command line, such as `"dns records"`; `""` is the root. Default: the first tag in kebab case, else `""`. */
	readonly group?: string | undefined;
	/** Default: the operationId in kebab case, without a leading `<group>-`. */
	readonly name?: string | undefined;
	readonly hidden?: boolean | undefined;
	/** Default: the operation's summary. */
	readonly description?: string | undefined;
	/** Flag or argument names, by the spec's parameter or top-level body field name. Default: the name in kebab case. */
	readonly flagName?: { readonly [Name in InputNamesOf<Op>]?: string | undefined } | undefined;
	/** Parameters that become positional arguments, in order. Default: the path parameters in template order. */
	readonly positional?: ReadonlyArray<ParamNamesOf<Op>> | undefined;
	/** Parameters or top-level body fields the command fills itself, with no input. Called before each request. */
	readonly bind?:
		| {
				readonly [Name in InputNamesOf<Op>]?:
					| ((ctx: ContextBag<Deps>) => string | Promise<string>)
					| undefined;
		  }
		| undefined;
	/** The message `.onConfirm()` gets before each request. Without `.onConfirm()`, the operation is left out. */
	readonly confirm?: string | false | undefined;
	/** The next page's request for `--paginate`, or `undefined` after the last page. Default: `defineApi`'s `paginate`. */
	readonly paginate?:
		| ((response: Response) => ApiRequest | undefined | Promise<ApiRequest | undefined>)
		| undefined;
	/** The command's result from the response body, such as `(body) => (body as { result: unknown }).result`. */
	// oxlint-disable-next-line quality/no-unknown-returns -- the user's `unwrap` returns the command's result, which may be any value, as an action's result may.
	readonly unwrap?: ((body: unknown, response: Response) => unknown) | undefined;
	/** The JSON Schema of the result after `unwrap`, as JSON data; without it, an `unwrap`ped command advertises no output schema. */
	readonly outputSchema?: GivenJson | boolean | undefined;
}

/** An `.override()` entry: an {@link OperationOverride} and the method and path it was written for. */
export type OverrideEntry<Deps extends ContextMap = NoKeys, Op = unknown> = OperationOverride<
	Deps,
	Op
> & {
	/** Fails `crust build` if the route moved (`override-stale`), unless the operation is excluded or skipped. */
	readonly expect?: { readonly method: string; readonly path: string } | undefined;
};

/** The fields the generator reads; an override's other keys are a package's command keys. */
const GENERATOR_FIELDS = {
	exclude: true,
	group: true,
	name: true,
	hidden: true,
	description: true,
	flagName: true,
	positional: true,
	bind: true,
	confirm: true,
	paginate: true,
	unwrap: true,
	outputSchema: true,
	expect: true,
} as const satisfies Record<Exclude<keyof OverrideEntry, keyof CommandExtras>, true>;

/** The keys of `fields` that packages own on commands (`CommandExtras`), for the command's metadata. */
export function commandExtras(fields: OperationOverride): CommandExtras {
	return Object.fromEntries(
		Object.entries(fields).filter(([key]) => !Object.hasOwn(GENERATOR_FIELDS, key)),
	);
}

type InputNamesOf<Op> = unknown extends Op ? string : ParamNamesOf<Op> | BodyNamesOf<Op>;

/** The rule's fields, each replaced by the entry's when the entry sets it. */
export function mergeOverride(
	rule: OperationOverride | undefined,
	entry: OperationOverride | undefined,
): OperationOverride {
	return Object.fromEntries(
		[...Object.entries(rule ?? {}), ...Object.entries(entry ?? {})].filter(
			([, value]) => value !== undefined,
		),
	);
}
