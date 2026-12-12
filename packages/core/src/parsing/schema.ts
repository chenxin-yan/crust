import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import { normalizeStandardIssues } from "@crustjs/utils/schema";
import type {
	StandardJSONSchema,
	StandardSchema,
	StandardTyped,
	ValidationIssue,
} from "@crustjs/utils/schema";

import { CrustError } from "../errors.ts";
import type { ArgsDef, FlagsDef, ParseResult, ValidatedInput } from "../types.ts";
import type { ArgvParseResult } from "./parser.ts";
import { flagEntries, flagsMayDeclare } from "./spellings.ts";

/**
 * What `.output()` takes: a Standard Schema, which validates the result, or a declaration, which
 * only types it.
 */
export type OutputSchema = StandardSchema | OutputDeclaration;

/**
 * A Standard Typed object that says it validates nothing: `validate` is absent. It declares a
 * result's type (and, with Standard JSON Schema converters, its JSON Schema); TypeScript's check of
 * the action's return is the only check.
 */
export type OutputDeclaration = StandardTyped & {
	readonly "~standard": { readonly validate?: never };
};

/**
 * Declares a command's result for `.output()` without validating it: the result has type `T`,
 * which TypeScript checks against what the action completes with, and nothing runs at run time.
 * With `jsonSchema`, a draft 2020-12 JSON Schema, the command also publishes it as its output
 * schema.
 *
 * @example
 * ```ts
 * new Crust("report").output(declareOutput<Report>()).action(() => buildReport());
 * ```
 */
export function declareOutput<T>(): StandardTyped<T>;
export function declareOutput<T>(jsonSchema: JsonObject): StandardJSONSchema<T>;
export function declareOutput<T>(jsonSchema?: JsonObject): StandardTyped<T> {
	if (jsonSchema === undefined) {
		return { "~standard": { version: 1, vendor: "crust" } };
	}
	// The schema is given in one dialect and is not translated: another target is refused, as the
	// Standard JSON Schema spec asks of a converter that cannot produce it.
	const convert = ({ target }: { readonly target: string }) => {
		if (target !== "draft-2020-12") {
			throw new Error(`declareOutput() holds a draft 2020-12 JSON Schema, not ${target}`);
		}
		return jsonSchema;
	};
	const declared: StandardJSONSchema<T> = {
		"~standard": { version: 1, vendor: "crust", jsonSchema: { input: convert, output: convert } },
	};
	return declared;
}

// Standard Schema validation is async-capable, including promises from other realms.
type ValidateResult = Awaited<ReturnType<StandardSchema["~standard"]["validate"]>>;

export async function runSchema(
	schema: StandardSchema,
	raw: unknown,
	path: ReadonlyArray<PropertyKey>,
	issues: Array<ValidationIssue>,
): Promise<{ readonly ok: false } | { readonly ok: true; readonly value: unknown }> {
	return schemaResult(await schema["~standard"].validate(raw), path, issues);
}

function schemaResult(
	result: ValidateResult,
	path: ReadonlyArray<PropertyKey>,
	issues: Array<ValidationIssue>,
): { readonly ok: false } | { readonly ok: true; readonly value: unknown } {
	if (result.issues) {
		issues.push(...normalizeStandardIssues(result.issues, path));
		return { ok: false };
	}
	return { ok: true, value: result.value };
}

/**
 * Apply Standard Schemas declared on arg/flag definitions.
 *
 * Runs after syntax parsing and structural validation: each schema receives
 * the raw parsed value (`string | undefined` for args, the raw token value
 * for flags, parsed JSON for `json` flags, arrays for variadic/multiple) and
 * exclusively owns coercion, defaults, requiredness, and validation. Returns transformed copies of
 * `args`/`flags`; definitions without a schema pass through unchanged.
 *
 * @throws {CrustError} `VALIDATION` aggregating every schema issue
 */
export async function applySchemas<A extends ArgsDef = ArgsDef, F extends FlagsDef = FlagsDef>(
	node: { args: A; effectiveFlags: F },
	parsed: Pick<ParseResult<A, F>, "args" | "flags">,
): Promise<ValidatedInput<A, F>> {
	if (
		node.args.every((def) => def.schema === undefined) &&
		(!flagsMayDeclare(node.effectiveFlags, "schema") ||
			flagEntries(node.effectiveFlags).every(([, def]) => def.schema === undefined))
	) {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- Without schemas the outputs are the parsed values, copied as the path below copies them; TypeScript relates the raw parsed and inferred types only through `unknown`.
		return { args: { ...parsed.args }, flags: { ...parsed.flags } } as unknown as ValidatedInput<
			A,
			F
		>;
	}
	const issues: Array<ValidationIssue> = [];
	const args = new Map<string, unknown>(Object.entries(parsed.args));
	const flags = new Map<string, unknown>(Object.entries(parsed.flags));

	for (const def of node.args) {
		if (def.schema === undefined) {
			continue;
		}
		const result = await runSchema(def.schema, args.get(def.name), ["args", def.name], issues);
		if (result.ok) {
			args.set(def.name, result.value);
		}
	}

	for (const [name, def] of flagEntries(node.effectiveFlags)) {
		if (def.schema === undefined) {
			continue;
		}
		const result = await runSchema(def.schema, flags.get(name), ["flags", name], issues);
		if (result.ok) {
			flags.set(name, result.value);
		}
	}

	if (issues.length > 0) {
		const lines = issues.map((issue) => `  - ${issue.path}: ${issue.message}`);
		throw new CrustError("VALIDATION", `Invalid input:\n${lines.join("\n")}`, { issues });
	}

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The maps start with all parsed entries; on success schema-backed entries hold validated outputs, and callers have checked requiredness. `fromEntries` loses the definition-to-output mapping.
	return { args: Object.fromEntries(args), flags: Object.fromEntries(flags) } as ValidatedInput<
		A,
		F
	>;
}

/**
 * Validate Standard Schemas only for the arguments and flags named in `payload` that argv did
 * not give: binding drops those keys, so their values keep their usual check. A key named with
 * `undefined` is checked as it stands, unset or at its default.
 * Used by `ExtensionContext.bindText(payload, { validate: true })` so interactive prompts can
 * validate a single field's schema inline before committing the value.
 *
 * @throws {CrustError} `VALIDATION` with the schema's issues when any named field fails
 */
export async function validateBoundSchemas(
	node: { args: ArgsDef; effectiveFlags: FlagsDef },
	parsed: Pick<ArgvParseResult, "args" | "flags" | "sources">,
	payload: {
		readonly args?: object | undefined;
		readonly flags?: object | undefined;
	},
): Promise<void> {
	const issues: Array<ValidationIssue> = [];
	if (payload.args) {
		for (const def of node.args) {
			if (
				def.schema === undefined ||
				!Object.hasOwn(payload.args, def.name) ||
				parsed.sources.args[def.name] === "argv"
			) {
				continue;
			}
			await runSchema(def.schema, parsed.args[def.name], ["args", def.name], issues);
		}
	}
	if (payload.flags) {
		for (const [name, def] of flagEntries(node.effectiveFlags)) {
			if (
				def.schema === undefined ||
				!Object.hasOwn(payload.flags, name) ||
				parsed.sources.flags[name] === "argv"
			) {
				continue;
			}
			await runSchema(def.schema, parsed.flags[name], ["flags", name], issues);
		}
	}
	if (issues.length > 0) {
		const lines = issues.map((issue) => `  - ${issue.path}: ${issue.message}`);
		throw new CrustError("VALIDATION", `Invalid input:\n${lines.join("\n")}`, { issues });
	}
}

/**
 * Validate a Command Action result against its `.output()` schema. A declaration (no `validate`)
 * returns the result as it is: TypeScript checked the action's return against it.
 *
 * @returns The schema output, which replaces the result
 * @throws {CrustError} `OUTPUT` listing every schema issue
 * @throws {TypeError} when `validate` is present but not a function
 */
// oxlint-disable-next-line quality/no-unknown-returns -- the result is an action's erased result and the output an erased schema's: neither has a static type here, and the typed builder states the command's result.
export async function applyOutputSchema(schema: OutputSchema, result: unknown): Promise<unknown> {
	// `~standard` and `validate` are each read once, as for an argument's or flag's schema.
	const props: Partial<StandardSchema["~standard"]> = schema["~standard"];
	const { validate } = props;
	if (validate === undefined) {
		return result;
	}
	// A `validate` that is not a function, even one with a `call` method, is a malformed schema.
	if (typeof validate !== "function") {
		throw new TypeError("The .output() schema's ~standard.validate is not a function");
	}
	const issues: Array<ValidationIssue> = [];
	// `call` keeps `validate`'s receiver.
	const validated = schemaResult(await validate.call(props, result), [], issues);
	if (validated.ok) {
		return validated.value;
	}
	const lines = issues.map((issue) =>
		issue.path === "" ? `  - ${issue.message}` : `  - ${issue.path}: ${issue.message}`,
	);
	throw new CrustError("OUTPUT", `Invalid command result:\n${lines.join("\n")}`, { issues });
}

/**
 * The draft 2020-12 JSON Schema of a Standard Schema's input or output type,
 * through its Standard JSON Schema `~standard.jsonSchema` converter.
 *
 * Returns `undefined` when the schema has no converter (e.g. a Valibot schema
 * not wrapped with `toStandardJsonSchema`) or the converter throws because the
 * type cannot be represented (e.g. a Zod transform's output). The result is a
 * plain JSON copy: converters may attach extra keys (Zod adds a non-enumerable
 * `~standard`) that JSON data checks reject.
 *
 * @example
 * ```ts
 * standardJsonSchema(z.object({ id: z.number() }), "output");
 * // => { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", … }
 * ```
 */
export function standardJsonSchema(
	schema: StandardTyped,
	direction: "input" | "output",
): JsonObject | undefined {
	// Standard JSON Schema is optional on a Standard Schema; check before calling.
	const props: Partial<StandardJSONSchema["~standard"]> = schema["~standard"];
	const jsonSchema = props.jsonSchema;
	if (typeof jsonSchema?.[direction] !== "function") {
		return undefined;
	}
	try {
		// A JSON round trip, not `structuredClone`: it drops what JSON Schema cannot hold.
		const parsed = parseJsonText(
			JSON.stringify(jsonSchema[direction]({ target: "draft-2020-12" })),
		);
		return isJsonObject(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}
