import type {
	StandardJSONSchemaV1,
	StandardSchemaV1,
	StandardTypedV1,
} from "@standard-schema/spec";

import type {
	InferInput,
	InferOutput,
	StandardJSONSchema,
	StandardSchema,
	StandardTyped,
} from "../src/schema.ts";

// `schema.ts` holds a copy of the Standard Schema types, so that no published package depends on
// `@standard-schema/spec`. These cases fail to compile when the copy and the spec drift apart.

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

interface User {
	readonly id: number;
}

// Every object the spec's types describe is accepted where Crust takes one.
function _crustAcceptsWhatTheSpecDescribes(
	typed: StandardTypedV1<string, User>,
	schema: StandardSchemaV1<string, User>,
	jsonSchema: StandardJSONSchemaV1<string, User>,
) {
	const asTyped: StandardTyped<string, User> = typed;
	const asSchema: StandardSchema<string, User> = schema;
	const asJsonSchema: StandardJSONSchema<string, User> = jsonSchema;
	// A Standard Schema and a Standard JSON Schema are Standard Typed objects, as in the spec.
	const schemaAsTyped: StandardTyped<string, User> = schema;
	const jsonSchemaAsTyped: StandardTyped<string, User> = jsonSchema;
	return [asTyped, asSchema, asJsonSchema, schemaAsTyped, jsonSchemaAsTyped];
}

// Every object Crust's types describe, such as a declaration it builds, is one the spec describes.
function _theSpecAcceptsWhatCrustDescribes(
	typed: StandardTyped<string, User>,
	schema: StandardSchema<string, User>,
	jsonSchema: StandardJSONSchema<string, User>,
) {
	const asTyped: StandardTypedV1<string, User> = typed;
	// The copy's `validate` leaves out the optional `options` parameter, which Crust never
	// passes; a function taking fewer parameters still fits the spec's signature.
	const asSchema: StandardSchemaV1<string, User> = schema;
	const asJsonSchema: StandardJSONSchemaV1<string, User> = jsonSchema;
	return [asTyped, asSchema, asJsonSchema];
}

// The inferred types agree with the spec's own inference.
type _inferInput = Expect<
	Equal<
		InferInput<StandardSchemaV1<string, User>>,
		StandardSchemaV1.InferInput<StandardSchemaV1<string, User>>
	>
>;
type _inferOutput = Expect<
	Equal<
		InferOutput<StandardSchemaV1<string, User>>,
		StandardSchemaV1.InferOutput<StandardSchemaV1<string, User>>
	>
>;
type _inferTypedOutput = Expect<
	Equal<
		InferOutput<StandardTypedV1<string, User>>,
		StandardTypedV1.InferOutput<StandardTypedV1<string, User>>
	>
>;
