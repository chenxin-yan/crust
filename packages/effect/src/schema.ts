import { Schema } from "effect";
import type { StandardSchema } from "effect";

/**
 * Makes an Effect schema one that Crust can both validate with and describe, for `.output()` or
 * the `schema` of an argument or a flag: the `validate` of `Schema.toStandardSchemaV1` and the
 * JSON Schema converters of `Schema.toStandardJSONSchemaV1`, on one value.
 *
 * With `Schema.toStandardSchemaV1` alone, values are validated but nothing reports the missing
 * JSON Schema: the Command Snapshot has no `outputSchema` or `inputSchema`, so the `schema`
 * command, skill pages and MCP tools lack it too.
 *
 * Validation decodes: Crust hands the schema its `Encoded` type (the action's return, or the raw
 * argument or flag value) and gives back its `Type`. For `.output()`, keep `Type` plain JSON data:
 * the JSON Schema describes Effect's JSON encoding of `Type`, not the decoded value Crust returns.
 *
 * @param schema - An Effect schema whose decoding requires no service
 * @param options - The options of `Schema.toStandardSchemaV1`: issue-message hooks and parse options
 * @returns A copy of the schema, with `~standard.validate` and `~standard.jsonSchema`
 *
 * @example
 * ```ts
 * const Status = Schema.Struct({ id: Schema.Finite, state: Schema.Literals(["up", "down"]) });
 *
 * new Crust("status").output(standardSchema(Status)).action(() => ({ id: 1, state: "up" }));
 * ```
 */
export function standardSchema<S extends Schema.ConstraintDecoder<unknown>>(
	schema: S,
	options?: Parameters<typeof Schema.toStandardSchemaV1>[1],
): StandardSchema.StandardSchemaV1<S["Encoded"], S["Type"]> &
	StandardSchema.StandardJSONSchemaV1<S["Encoded"], S["Type"]> &
	S {
	return Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schema, options));
}
