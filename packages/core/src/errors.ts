import type { CommandSnapshot } from "./command/snapshot.ts";

/** A value thrown by user code crossing a Core error boundary. */
// oxlint-disable-next-line quality/no-unknown-type-aliases -- JavaScript can throw any value, so a caught value has no narrower type; the alias marks the parameters that receive one.
export type CaughtError = unknown;

// ────────────────────────────────────────────────────────────────────────────
// CrustErrorCode — Discriminated error codes
// ────────────────────────────────────────────────────────────────────────────

/** Details for a subcommand token that could not be resolved. */
export interface CommandNotFoundErrorDetails {
	/** Unrecognized subcommand token. */
	input: string;
	/** Canonical names of visible available child commands. */
	available: Array<string>;
	/** Canonical path to the command whose child could not be resolved. */
	commandPath: Array<string>;
	/**
	 * Readonly snapshot of the parent command, for a renderer to read. `CrustError` makes it
	 * non-enumerable on the details it is given, so `JSON.stringify(error)`, a spread and
	 * `Object.keys()` leave it out; details that refuse the change, such as frozen ones, keep it.
	 */
	parentCommand: CommandSnapshot;
}

/** Aggregated Standard Schema validation failures; required-value failures carry no details. */
export interface ValidationErrorDetails {
	/** Issues normalized under `args.<name>` or `flags.<name>`; from `parseValue()`, relative to the value. */
	issues: ReadonlyArray<{ readonly message: string; readonly path: string }>;
}

/** Standard Schema issues from a command result rejected by its `.output()` schema. */
export interface OutputErrorDetails {
	/** Issues with paths relative to the result (`""` for the result itself). */
	issues: ReadonlyArray<{ readonly message: string; readonly path: string }>;
}

/** `details.reason` values Core sets on `PARSE` errors. */
export type ParseErrorReason =
	| "unknown-flag"
	| "missing-value"
	| "unexpected-value"
	| "unknown-argument"
	| "positional-gap";

/**
 * `details.reason` values Core sets on `DEFINITION` errors. Checks of a CLI's definition (names,
 * spellings, collisions) run from source and in `crust build`, not in built artifacts: each tests
 * `typeof __CRUST_BUILT__ === "undefined"` literally where it runs, so the bundler that defines
 * `__CRUST_BUILT__` drops it. The Context reasons (`missing-context`, `context-*`,
 * `flags-before-validation`), `extension-defer-after-setup`, `foreign-group-handle`,
 * `foreign-handle`, and `missing-extension` are raised wherever the CLI runs, except `context-flags-not-parsed` when
 * preparation throws it for a same-name Context or provider whose flags differ from the declared
 * Context's, which is a definition check.
 */
export type DefinitionErrorReason =
	| "alias-collision"
	| "command-collision"
	| "context-after-disposal"
	| "context-cycle"
	| "context-defer-after-setup"
	| "context-during-disposal"
	| "context-flags-not-parsed"
	| "duplicate-id"
	| "duplicate-no-action"
	| "duplicate-owner"
	| "duplicate-renderer"
	| "duplicate-section"
	| "empty-delimiter"
	| "empty-env"
	| "empty-id"
	| "empty-name"
	| "empty-spelling"
	| "extension-defer-after-setup"
	| "factory-id-mismatch"
	| "flag-collision"
	| "flag-shape-mismatch"
	| "flags-before-validation"
	| "foreign-command-builder"
	| "foreign-group-handle"
	| "foreign-handle"
	| "integer-like-name"
	| "invalid-alias"
	| "invalid-flags"
	| "invalid-name"
	| "invalid-owned-key"
	| "invalid-section-path"
	| "invalid-sections"
	| "invalid-short"
	| "invalid-spelling"
	| "missing-context"
	| "missing-extension"
	| "reserved-name"
	| "reserved-no-prefix"
	| "reserved-spelling"
	| "unknown-handle-flag"
	| "unowned-key";

/** Details for argv syntax or built-in value parsing failures. */
export interface ParseErrorDetails {
	/**
	 * The offending flag. For `"unknown-flag"` it is the supplied name without
	 * leading dashes (`--nope` and `-x` report `"nope"` and `"x"`); for
	 * `"missing-value"` and `"unexpected-value"` it is the canonical flag name.
	 */
	readonly flag?: string | undefined;
	/** The offending argument name, for `"positional-gap"` and `"unknown-argument"`. */
	readonly argument?: string | undefined;
	/** Open so other packages can add reasons; `string & {}` keeps Core's literals in autocomplete. */
	readonly reason?: ParseErrorReason | (string & {}) | undefined;
}

/** Details for runtime recipe, Extension, Context, and documentation failures. */
export interface DefinitionErrorDetails {
	readonly subject?: "command" | "context" | "extension" | "flag" | "argument" | undefined;
	readonly name?: string | undefined;
	/** Open so other packages can add reasons; `string & {}` keeps Core's literals in autocomplete. */
	readonly reason?: DefinitionErrorReason | (string & {}) | undefined;
}

/** One environment variable that failed; its value is never recorded. */
export interface EnvIssue {
	/** Variable name as declared. */
	readonly name: string;
	/** Declared expectation, e.g. `"number"` or `"one of: debug, info"`. */
	readonly expected: string;
	/** Whether the variable was unset or held a value that failed parsing or validation. */
	readonly received: "missing" | "invalid";
}

/** Every missing or invalid variable of one `@crustjs/env` definition. */
export interface EnvErrorDetails {
	readonly issues: ReadonlyArray<EnvIssue>;
}

export interface CrustErrorDetailsMap {
	DEFINITION: DefinitionErrorDetails | undefined;
	VALIDATION: ValidationErrorDetails | undefined;
	PARSE: ParseErrorDetails | undefined;
	COMMAND_NOT_FOUND: CommandNotFoundErrorDetails;
	ENV: EnvErrorDetails;
	OUTPUT: OutputErrorDetails;
}

/**
 * All possible error codes emitted by Crust.
 *
 * - `DEFINITION` — Runtime recipe, Extension, Context, or documentation definition failure
 * - `VALIDATION` — Required-value or Standard Schema validation failure
 * - `PARSE` — Argv syntax, structured `run()` input binding, or built-in value parsing failure
 * - `COMMAND_NOT_FOUND` — Unrecognised subcommand at the current level
 * - `ENV` — Missing or invalid `@crustjs/env` variables (values redacted)
 * - `OUTPUT` — A Command Action result rejected by the command's `.output()` schema
 *
 * @example
 * ```ts
 * const outcome = await run(app, path, input);
 * if (outcome.status === "failed") {
 *   const err = outcome.error;
 *   if (err instanceof CrustError) {
 *     switch (err.code) {
 *       case "VALIDATION":
 *       case "PARSE":
 *         console.error(err.message);
 *         break;
 *     }
 *   }
 * }
 * ```
 */
export type CrustErrorCode = keyof CrustErrorDetailsMap;
export type CrustErrorDetails<C extends CrustErrorCode> = CrustErrorDetailsMap[C];

export interface CrustErrorJson<C extends CrustErrorCode> {
	code: C;
	message: string;
	details: CrustErrorDetails<C>;
}

/** A `CrustError` of each code; checking `code` narrows `details`. */
type AnyCrustError = { [C in CrustErrorCode]: CrustError<C> }[CrustErrorCode];

// ────────────────────────────────────────────────────────────────────────────
// CrustError — Custom error class
// ────────────────────────────────────────────────────────────────────────────

/**
 * A typed error for runtime recipe, Extension, Context, documentation, argv, and validation failures.
 *
 * Every `CrustError` carries a {@link CrustErrorCode} that identifies the specific
 * failure, enabling programmatic error handling without fragile message parsing.
 *
 * @example
 * ```ts
 * import { CrustError, run } from "@crustjs/core";
 *
 * const outcome = await run(app, ["deploy"], { args: { target: "prod" } });
 * if (outcome.status === "failed") {
 *   const err = outcome.error;
 *   if (err instanceof CrustError) {
 *     console.error(`[${err.code}] ${err.message}`);
 *   }
 * }
 * ```
 */
export class CrustError<C extends CrustErrorCode = CrustErrorCode> extends Error {
	/** Machine-readable error code for programmatic handling */
	readonly code: C;
	/** Structured payload for programmatic handling */
	readonly details: CrustErrorDetails<C>;
	/** Optional wrapped original error/value */
	override cause?: unknown;

	constructor(
		code: C,
		message: string,
		...details: undefined extends CrustErrorDetails<C>
			? [] | [CrustErrorDetails<C>]
			: [CrustErrorDetails<C>]
	) {
		super(message);
		this.name = "CrustError";
		this.code = code;
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the rest tuple is empty only when `CrustErrorDetails<C>` admits `undefined`, and TypeScript cannot narrow a tuple typed by a condition on the generic `C`.
		this.details = details[0] as CrustErrorDetails<C>;
		// The one place that keeps an unknown command's parent snapshot out of the error's JSON:
		// enumerable, it would print the command tree and build every lazy command on the way.
		// Marked on the details as given, so their prototype, their other properties and a snapshot
		// already hidden stay as they are. `Reflect`, which reports a refusal where `Object` throws:
		// details that cannot be changed, frozen or behind a proxy, are left alone.
		const [given] = details;
		if (
			code === "COMMAND_NOT_FOUND" &&
			given !== undefined &&
			Object.getOwnPropertyDescriptor(given, "parentCommand")?.configurable
		) {
			Reflect.defineProperty(given, "parentCommand", { enumerable: false });
		}
	}

	// A class's `instanceof` narrowing otherwise yields `CrustError<any>`. On
	// `CrustError` itself the predicate yields one member per code, so checking
	// `code` narrows `details`. Subclasses narrow to their prototype: an identity
	// check (not assignability) and `prototype` (not a public construct signature)
	// keep structurally compatible subclasses and non-public constructors working.
	static override [Symbol.hasInstance]<Ctor extends { readonly prototype: unknown }>(
		this: Ctor,
		value: unknown,
		// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the identity comparison needs a type parameter that each side uses once: TypeScript relates two such deferred conditional types only when their checked types are identical.
	): value is (<X>() => X extends Ctor ? 1 : 2) extends <X>() => X extends typeof CrustError ? 1 : 2
		? AnyCrustError
		: Ctor["prototype"] {
		return Function.prototype[Symbol.hasInstance].call(this, value);
	}

	is<T extends CrustErrorCode>(code: T): this is CrustError<T> {
		return Object.is(this.code, code);
	}

	withCause(cause: unknown): this {
		this.cause = cause;
		return this;
	}

	toJSON(): CrustErrorJson<C> {
		return {
			code: this.code,
			message: this.message,
			details: this.details,
		};
	}
}
