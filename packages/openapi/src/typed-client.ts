import type { NoKeys } from "@crustjs/core";

/**
 * OpenAPI documents registered for typed `call()`s, by name. Empty unless a content mapper such as
 * inspex adds `"<name>": { paths; components; operations }` for each `<name>.openapi.jsonc` in the
 * program, in openapi-typescript's shapes.
 */
// oxlint-disable-next-line typescript/no-empty-object-type -- generated clients add keys by declaration merging.
export interface Specs {}

type Scalar = string | number | boolean;
/** A path, query or header parameter value: a scalar, an array of scalars, or an object of scalars. */
type ParamValue = Scalar | ReadonlyArray<Scalar> | { readonly [key: string]: Scalar | undefined };

/** What `call()` takes for an operation it has no types for. */
export interface CallInput {
	readonly path?: Readonly<Record<string, ParamValue>> | undefined;
	readonly query?: Readonly<Record<string, ParamValue | undefined>> | undefined;
	readonly header?: Readonly<Record<string, ParamValue | undefined>> | undefined;
	/** Sent as JSON. */
	readonly body?: unknown;
}

/** `call()` of an untyped client: any operationId, and an `unknown` result. */
export interface UntypedCall {
	// oxlint-disable-next-line quality/no-unknown-returns -- without a registered spec the result is `unknown` by design: reading a field fails with TS18046, the documented sign that the type mapper did not run.
	(operationId: string, input?: CallInput): Promise<unknown>;
}

type IsUnion<T, U = T> = [T] extends [never]
	? false
	: T extends unknown
		? [U] extends [T]
			? false
			: true
		: never;
type OperationsOf<Spec> = Spec extends { readonly operations: infer Operations }
	? Operations
	: unknown;

/**
 * The operations of the registered spec `Id`, or with no `Id` of the only registered spec;
 * `unknown` (untyped) when there is none, several and no `Id`, or `Id` is not registered.
 */
export type SpecOperationsOf<Registry, Id extends string> = [Id] extends [never]
	? [keyof Registry] extends [never]
		? unknown
		: IsUnion<keyof Registry> extends true
			? unknown
			: OperationsOf<Registry[keyof Registry]>
	: Id extends keyof Registry
		? OperationsOf<Registry[Id]>
		: unknown;

type Defined<T> = Exclude<T, undefined>;
type JsonMediaType =
	| "application/json"
	| `application/json;${string}`
	| `application/${string}+json`
	| `application/${string}+json;${string}`;

type ParamPart<Parameters, In extends "path" | "query"> = In extends keyof Parameters
	? [Defined<Parameters[In]>] extends [never]
		? unknown
		: undefined extends Parameters[In]
			? { readonly [_ in In]?: Defined<Parameters[In]> | undefined }
			: { readonly [_ in In]: Parameters[In] }
	: unknown;
/** The `Accept` override `call()` sends instead of its own, whatever headers the spec declares. */
type AcceptOverride = {
	readonly Accept?: string | undefined;
	readonly accept?: string | undefined;
};
type HeaderPart<Parameters> = "header" extends keyof Parameters
	? [Defined<Parameters["header"]>] extends [never]
		? { readonly header?: AcceptOverride | undefined }
		: undefined extends Parameters["header"]
			? { readonly header?: (Defined<Parameters["header"]> & AcceptOverride) | undefined }
			: { readonly header: Parameters["header"] & AcceptOverride }
	: { readonly header?: AcceptOverride | undefined };
// The JSON media type's schema; without one, every media type's.
type MediaOf<Content> = [Extract<keyof Content, JsonMediaType>] extends [never]
	? Content[keyof Content]
	: Content[Extract<keyof Content, JsonMediaType>];
// Read by index, not `infer`: inferring from an optional property drops its `undefined`.
type BodyPart<Op> = BodyOf<Op extends { requestBody?: unknown } ? Op["requestBody"] : undefined>;
type BodyOf<Body> = [Defined<Body>] extends [never]
	? unknown
	: Defined<Body> extends { content: infer Content }
		? undefined extends Body
			? { readonly body?: MediaOf<Content> | undefined }
			: { readonly body: MediaOf<Content> }
		: unknown;
type Flatten<T> = { [K in keyof T]: T[K] } & {};

// `keyof never` is every key, so an absent location (typed `never`) must give no names.
type KeysOf<T> = [T] extends [never] ? never : keyof T & string;
type LocationNames<Parameters, In extends string> = In extends keyof Parameters
	? KeysOf<Defined<Parameters[In]>>
	: never;
/** The names of an operation's path, query and header parameters; `string` when untyped. */
export type ParamNamesOf<Op> = unknown extends Op
	? string
	: Op extends { parameters: infer Parameters }
		? LocationNames<Parameters, "path" | "query" | "header">
		: never;
type ObjectKeys<T> =
	T extends ReadonlyArray<unknown> ? never : T extends object ? KeysOf<T> : never;
type JsonBodyNames<Body> = [Defined<Body>] extends [never]
	? never
	: Defined<Body> extends { content: infer Content }
		? ObjectKeys<Content[Extract<keyof Content, JsonMediaType>]>
		: never;
/** The top-level property names of an operation's JSON request body. */
export type BodyNamesOf<Op> = Op extends { requestBody?: unknown }
	? JsonBodyNames<Op["requestBody"]>
	: never;

/** The input of a typed operation: each of `path`, `query`, `header` and `body` it takes. */
type OperationInput<Op> = Flatten<
	(Op extends { parameters: infer Parameters }
		? ParamPart<Parameters, "path"> & ParamPart<Parameters, "query"> & HeaderPart<Parameters>
		: { readonly header?: AcceptOverride | undefined }) &
		BodyPart<Op>
>;

type IsSuccess<Status> = `${Status & (string | number)}` extends `2${string}` ? true : false;
type ResponseData<Response> = Response extends { content?: infer Content }
	? [Defined<Content>] extends [never]
		? undefined
		: [Extract<keyof Defined<Content>, JsonMediaType>] extends [never]
			? unknown
			: Defined<Content>[Extract<keyof Defined<Content>, JsonMediaType>]
	: undefined;
type OrUnknown<T> = [T] extends [never] ? unknown : T;
/** The JSON body of the operation's 2xx responses; `undefined` without content, else `unknown`. */
type OperationResult<Op> = Op extends { responses: infer Responses }
	? OrUnknown<
			{
				[Status in keyof Responses]: IsSuccess<Status> extends true
					? ResponseData<Responses[Status]>
					: never;
			}[keyof Responses]
		>
	: unknown;

type RequiredKeys<T> = { [K in keyof T]-?: NoKeys extends Pick<T, K> ? never : K }[keyof T];
// Every input has an optional `header` for the Accept override, so it is never `{}`, which would
// accept any property and even a primitive.
type InputArgs<Op> = [RequiredKeys<OperationInput<Op>>] extends [never]
	? [input?: OperationInput<Op>]
	: [input: OperationInput<Op>];
// After an unknown id, TypeScript checks `call` again with `Id` as every id; computing every input
// then exceeds the instantiation limit on large specs (TS2589) instead of reporting the id (TS2345).
// A spec with one operation has no such union, so its input is still checked.
type InputFor<Operations, Id extends keyof Operations> = [keyof Operations] extends [Id]
	? IsUnion<Id> extends true
		? [input?: unknown]
		: InputArgs<Operations[Id]>
	: InputArgs<Operations[Id]>;

/** `call()` typed by a registered spec's operations. */
export interface TypedCall<Operations> {
	<const Id extends keyof Operations & string>(
		operationId: Id,
		...input: InputFor<Operations, Id>
	): Promise<OperationResult<Operations[Id]>>;
}
