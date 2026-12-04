import { CrustError } from "@crustjs/core";
import type { CrustErrorCode, CrustErrorDetails } from "@crustjs/core";
import { Cause, Data, Effect, Exit } from "effect";

/** Fields shared by every tagged Crust error; `cause` keeps the original for rethrow. */
interface CrustErrorFields<C extends CrustErrorCode> {
	readonly message: string;
	readonly details: CrustErrorDetails<C>;
	readonly cause: CrustError<C>;
}

type TaggedCrustError<Tag extends string, C extends CrustErrorCode> = new (
	fields: CrustErrorFields<C>,
) => Cause.YieldableError & { readonly _tag: Tag } & CrustErrorFields<C>;

// Bases are hoisted into typed consts: isolatedDeclarations rejects call
// expressions in an exported class's extends clause (TS9021).
const tagged = <Tag extends string, C extends CrustErrorCode>(tag: Tag): TaggedCrustError<Tag, C> =>
	Data.TaggedError(tag);
const DefinitionBase: TaggedCrustError<"CrustDefinitionError", "DEFINITION"> =
	/* @__PURE__ */ tagged("CrustDefinitionError");
const ValidationBase: TaggedCrustError<"CrustValidationError", "VALIDATION"> =
	/* @__PURE__ */ tagged("CrustValidationError");
const ParseBase: TaggedCrustError<"CrustParseError", "PARSE"> =
	/* @__PURE__ */ tagged("CrustParseError");
const CommandNotFoundBase: TaggedCrustError<"CrustCommandNotFoundError", "COMMAND_NOT_FOUND"> =
	/* @__PURE__ */ tagged("CrustCommandNotFoundError");
const EnvBase: TaggedCrustError<"CrustEnvError", "ENV"> = /* @__PURE__ */ tagged("CrustEnvError");
const OutputBase: TaggedCrustError<"CrustOutputError", "OUTPUT"> =
	/* @__PURE__ */ tagged("CrustOutputError");

export class CrustDefinitionError extends DefinitionBase {}
export class CrustValidationError extends ValidationBase {}
export class CrustParseError extends ParseBase {}
export class CrustCommandNotFoundError extends CommandNotFoundBase {}
export class CrustEnvError extends EnvBase {}
export class CrustOutputError extends OutputBase {}

export type CrustTaggedError =
	| CrustDefinitionError
	| CrustValidationError
	| CrustParseError
	| CrustCommandNotFoundError
	| CrustEnvError
	| CrustOutputError;

const fields = <C extends CrustErrorCode>(error: CrustError<C>): CrustErrorFields<C> => ({
	message: error.message,
	details: error.details,
	cause: error,
});

/**
 * The tagged class for a {@link CrustError}'s `code`, or `undefined` for a code it has none for: one
 * added by augmenting `CrustErrorDetailsMap`.
 */
function taggedCrustError(error: CrustError): CrustTaggedError | undefined {
	if (error.is("DEFINITION")) {
		return new CrustDefinitionError(fields(error));
	}
	if (error.is("VALIDATION")) {
		return new CrustValidationError(fields(error));
	}
	if (error.is("PARSE")) {
		return new CrustParseError(fields(error));
	}
	if (error.is("ENV")) {
		return new CrustEnvError(fields(error));
	}
	if (error.is("OUTPUT")) {
		return new CrustOutputError(fields(error));
	}
	if (error.is("COMMAND_NOT_FOUND")) {
		return new CrustCommandNotFoundError(fields(error));
	}
	return undefined;
}

/**
 * Wrap a caught {@link CrustError} in the tagged class for its `code`. Throws `error` itself for a
 * code with no tagged class, one added by augmenting `CrustErrorDetailsMap`.
 */
export function fromCrustError(error: CrustError): CrustTaggedError {
	const wrapped = taggedCrustError(error);
	if (wrapped === undefined) {
		throw error;
	}
	return wrapped;
}

function isCrustTaggedError(value: unknown): value is CrustTaggedError {
	return (
		value instanceof CrustDefinitionError ||
		value instanceof CrustValidationError ||
		value instanceof CrustParseError ||
		value instanceof CrustCommandNotFoundError ||
		value instanceof CrustEnvError ||
		value instanceof CrustOutputError
	);
}

/** Matches Core's cancellation check: prompts reject with a `DOMException` named `AbortError`. */
function isAbortError(value: unknown): value is Error {
	return value instanceof Error && value.name === "AbortError";
}

/**
 * Lift a throwing thunk or promise into an Effect. A thrown `CrustError`
 * fails with its tagged wrapper, an `AbortError` interrupts the fiber, and
 * anything else, including a `CrustError` of a code with no tagged class, is a defect.
 */
export function tryCrust<A>(
	evaluate: () => A | PromiseLike<A>,
): Effect.Effect<A, CrustTaggedError> {
	return Effect.tryPromise({
		try: () => Promise.resolve().then(evaluate),
		catch: (error) => error,
	}).pipe(
		Effect.catch((error) => {
			if (isAbortError(error)) {
				return Effect.interrupt;
			}
			const wrapped = error instanceof CrustError ? taggedCrustError(error) : undefined;
			return wrapped === undefined ? Effect.die(error) : Effect.fail(wrapped);
		}),
	);
}

/** Rethrow the original error behind a failed Cause so Core renders it unchanged. */
function unwrapCause(cause: Cause.Cause<unknown>): never {
	if (Cause.hasInterruptsOnly(cause)) {
		throw new DOMException("Effect was interrupted.", "AbortError");
	}
	const error = Cause.squash(cause);
	throw isCrustTaggedError(error) ? error.cause : error;
}

/** Return the success value; failures rethrow the original error, interruption an `AbortError`. */
export function unwrapExit<A, E>(exit: Exit.Exit<A, E>): A {
	if (Exit.isSuccess(exit)) {
		return exit.value;
	}
	return unwrapCause(exit.cause);
}
