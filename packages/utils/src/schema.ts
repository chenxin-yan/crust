// ────────────────────────────────────────────────────────────────────────────
// @crustjs/utils/schema — low-level Standard Schema helpers
// ────────────────────────────────────────────────────────────────────────────
//
// Portable Standard Schema helpers shared internally by Crust packages. This
// module intentionally stays provider-agnostic: no vendor
// introspection, no metadata/default extraction, and no package-specific error
// wrappers.

// This structural consumer subset mirrors @standard-schema/spec v1.1.0.
// Validation options are omitted because Crust never passes them; requiring
// their vendor-specific shape would reject otherwise compatible schemas.
// `schema.test-d.ts` checks this copy against the spec's own types.

/** The Standard Typed types interface. */
interface StandardSchemaTypes<Input = unknown, Output = Input> {
	/** The input type of the schema. */
	readonly input: Input;
	/** The output type of the schema. */
	readonly output: Output;
}

/** The result interface if validation succeeds. */
interface StandardSchemaSuccessResult<Output> {
	/** The typed output value. */
	readonly value: Output;
	/** A falsy value for `issues` indicates success. */
	readonly issues?: undefined;
}

/** The result interface if validation fails. */
interface StandardSchemaFailureResult {
	/** The issues of failed validation. */
	readonly issues: ReadonlyArray<StandardSchemaIssue>;
}

/** The result interface of the validate function. */
type StandardSchemaResult<Output> =
	| StandardSchemaSuccessResult<Output>
	| StandardSchemaFailureResult;

/** The issue interface of the failure output. */
interface StandardSchemaIssue {
	/** The error message of the issue. */
	readonly message: string;
	/** The path of the issue, if any. */
	readonly path?: ReadonlyArray<PropertyKey | StandardSchemaPathSegment> | undefined;
}

/** The path segment interface of the issue. */
interface StandardSchemaPathSegment {
	/** The key representing a path segment. */
	readonly key: PropertyKey;
}

/** The Standard Typed properties interface: what every Standard interface's `~standard` holds. */
interface StandardTypedProps<Input = unknown, Output = Input> {
	/** The version number of the standard. */
	readonly version: 1;
	/** The vendor name of the schema library. */
	readonly vendor: string;
	/** Inferred types associated with the schema. */
	readonly types?: StandardSchemaTypes<Input, Output> | undefined;
}

/** The Standard Schema properties interface. */
interface StandardSchemaProps<Input = unknown, Output = Input> extends StandardTypedProps<
	Input,
	Output
> {
	/** Validates unknown input values. */
	readonly validate: (
		value: StandardSchemaTypes["input"],
	) => StandardSchemaResult<Output> | Promise<StandardSchemaResult<Output>>;
}

/** Options for converting a schema to JSON Schema (Standard JSON Schema v1). */
interface StandardJSONSchemaOptions {
	/** The JSON Schema dialect, e.g. `"draft-2020-12"` or `"draft-07"`. */
	readonly target: "draft-2020-12" | "draft-07" | "openapi-3.0" | ({} & string);
	/** Vendor-specific conversion options. */
	// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- Standard JSON Schema v1 (`@standard-schema/spec` 1.1.0) types this as `Record<string, unknown>`, and the copy must accept every schema that conforms to it.
	readonly libraryOptions?: Record<string, unknown> | undefined;
}

/** The Standard JSON Schema properties interface. */
interface StandardJSONSchemaProps<Input = unknown, Output = Input> extends StandardTypedProps<
	Input,
	Output
> {
	/** Converts the input or the output type to JSON Schema. Either may throw when a type cannot be represented. */
	readonly jsonSchema: {
		// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- Standard JSON Schema v1 (`@standard-schema/spec` 1.1.0) types this as `Record<string, unknown>`, and the copy must accept every schema that conforms to it.
		readonly input: (options: StandardJSONSchemaOptions) => Record<string, unknown>;
		// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- Standard JSON Schema v1 (`@standard-schema/spec` 1.1.0) types this as `Record<string, unknown>`, and the copy must accept every schema that conforms to it.
		readonly output: (options: StandardJSONSchemaOptions) => Record<string, unknown>;
	};
}

// ────────────────────────────────────────────────────────────────────────────
// Standard Schema type aliases
// ────────────────────────────────────────────────────────────────────────────

/**
 * A Standard Typed object (`StandardTypedV1` in `@standard-schema/spec` v1.1.0): the
 * `~standard` properties every Standard Schema and Standard JSON Schema shares, and
 * nothing that validates. Its type parameters only declare types: annotate one,
 * `const result: StandardTyped<Report> = { "~standard": { version: 1, vendor: "acme" } }`,
 * to declare a type without a validator.
 */
export type StandardTyped<Input = unknown, Output = Input> = {
	/** The Standard Typed properties. */
	readonly "~standard": StandardTypedProps<Input, Output>;
};

/**
 * A Standard Schema-compatible schema object.
 *
 * Any schema library implementing the Standard Schema v1 spec
 * (Zod, Effect, Valibot, ArkType, etc.) produces objects matching this type.
 */
export type StandardSchema<Input = unknown, Output = Input> = {
	/** The Standard Schema properties. */
	readonly "~standard": StandardSchemaProps<Input, Output>;
};

/**
 * A schema that also implements Standard JSON Schema v1
 * (`@standard-schema/spec` v1.1.0): `~standard.jsonSchema` converts its input
 * or output type to JSON Schema. Both converters may throw when a type cannot
 * be represented. Separate from {@link StandardSchema} so schemas without it
 * stay valid everywhere.
 */
export type StandardJSONSchema<Input = unknown, Output = Input> = {
	/** The Standard JSON Schema properties. */
	readonly "~standard": StandardJSONSchemaProps<Input, Output>;
};

/**
 * Infer the input type a Standard Schema, or a {@link StandardTyped} declaration, accepts:
 * the phantom `types.input` when available, otherwise `unknown`, since `validate()` accepts
 * any value.
 */
export type InferInput<S extends StandardTyped> = S extends unknown
	? "types" extends keyof S["~standard"]
		? [NonNullable<S["~standard"]["types"]>] extends [never]
			? unknown
			: NonNullable<S["~standard"]["types"]>["input"]
		: unknown
	: never;

/** The `value` of the successful members of a `validate()` result. */
type SuccessValue<R> = R extends { readonly issues: ReadonlyArray<unknown> }
	? never
	: R extends { readonly value: infer Output }
		? Output
		: never;

/** The awaited successful result of a `validate()`; `unknown` for a declaration without one. */
type ValidatedOutput<Props> = Props extends { readonly validate: (value: never) => infer R }
	? SuccessValue<Awaited<R>>
	: unknown;

/**
 * Infer the output type produced by a Standard Schema on success, or declared by a
 * {@link StandardTyped} object: the phantom `types.output` when available, otherwise the
 * awaited successful `validate()` result, since `types` may be omitted or undefined.
 * Distributes so each member of a schema union keeps its own precedence.
 */
export type InferOutput<S extends StandardTyped> = S extends unknown
	? "types" extends keyof S["~standard"]
		? [NonNullable<S["~standard"]["types"]>] extends [never]
			? ValidatedOutput<S["~standard"]>
			: NonNullable<S["~standard"]["types"]>["output"]
		: ValidatedOutput<S["~standard"]>
	: never;

// ────────────────────────────────────────────────────────────────────────────
// Normalized validation issue
// ────────────────────────────────────────────────────────────────────────────

/**
 * A normalized validation issue used across schema-aware Crust packages.
 *
 * Provider issues may use path arrays. This type normalizes them to a
 * flat string-based dot-path for consistent rendering
 * and programmatic consumption.
 */
export interface ValidationIssue {
	/** Human-readable error message for this issue. */
	readonly message: string;
	/** Dot-path string describing the location of the issue (e.g. `"flags.verbose"`, `"args[0]"`). Empty string for root-level issues. */
	readonly path: string;
}

// ────────────────────────────────────────────────────────────────────────────
// Path formatting — normalize issue paths to dot-path strings
// ────────────────────────────────────────────────────────────────────────────

function isNumericPathSegment(segment: PropertyKey): segment is number {
	return typeof segment === "number";
}

/**
 * Format an issue path into a dot-path string.
 *
 * - Numeric keys (array indexes) are rendered with bracket notation: `items[0]`
 * - String/symbol keys are joined with dots: `flags.verbose`
 * - An empty path array produces an empty string (root-level issue)
 *
 * @example
 * ```ts
 * formatPath(["flags", "verbose"]);
 * // => "flags.verbose"
 *
 * formatPath(["args", 0]);
 * // => "args[0]"
 *
 * formatPath([]);
 * // => ""
 * ```
 */
function formatPath(path: ReadonlyArray<PropertyKey>): string {
	return path
		.map((segment, index) =>
			isNumericPathSegment(segment)
				? `[${segment}]`
				: index > 0
					? `.${String(segment)}`
					: String(segment),
		)
		.join("");
}

// ────────────────────────────────────────────────────────────────────────────
// Path normalization — Standard Schema issue paths → PropertyKey[]
// ────────────────────────────────────────────────────────────────────────────

function isStandardPathSegment(
	segment: PropertyKey | StandardSchemaPathSegment,
): segment is StandardSchemaPathSegment {
	return typeof segment === "object" && segment !== null && "key" in segment;
}

/**
 * Normalize a Standard Schema issue path to an array of `PropertyKey`.
 *
 * Standard Schema paths contain either bare `PropertyKey` values or
 * `{ key: PropertyKey }` segment objects; both forms are flattened to
 * plain `PropertyKey`. Returns an empty array for a root-level issue
 * (`undefined`).
 */
function normalizeStandardPath(
	path: ReadonlyArray<PropertyKey | StandardSchemaPathSegment> | undefined,
): Array<PropertyKey> {
	if (!path) {
		return [];
	}
	return path.map((segment) => (isStandardPathSegment(segment) ? segment.key : segment));
}

// ────────────────────────────────────────────────────────────────────────────
// Issue normalization — Standard Schema issues → ValidationIssue[]
// ────────────────────────────────────────────────────────────────────────────

/**
 * Normalize Standard Schema issues into canonical `ValidationIssue` objects.
 *
 * Applies an optional prefix (e.g. `["flags", "verbose"]`) to each issue
 * path, then formats each path to its canonical dot-path string. An empty
 * list is still a failure in Standard Schema, and becomes one issue,
 * `"Validation failed"` at the prefix.
 *
 * @param issues — Raw Standard Schema issues from a failed validation
 * @param prefix — Optional path segments prepended to each issue path
 */
export function normalizeStandardIssues(
	issues: ReadonlyArray<StandardSchemaIssue>,
	prefix: ReadonlyArray<PropertyKey> = [],
): Array<ValidationIssue> {
	if (issues.length === 0) {
		return [{ message: "Validation failed", path: formatPath(prefix) }];
	}
	return issues.map((issue) => {
		const resolvedPath = normalizeStandardPath(issue.path);
		const fullPath = [...prefix, ...resolvedPath];
		return {
			message: issue.message,
			path: formatPath(fullPath),
		};
	});
}
