import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";

export const EXIT_CODE_CANCELLED = 130;

// Shells can keep only the low byte. In particular, 256 would look like success.
export function isExitCode(code: number): boolean {
	return Number.isInteger(code) && code >= 0 && code <= 255;
}

export function isObjectLike(value: CaughtError): value is object {
	return typeof value === "object" && value !== null;
}

function isAbortError(error: CaughtError): error is Error {
	if (!(error instanceof Error)) {
		return false;
	}
	return error.name === "AbortError";
}

/**
 * Structural: down-level bundles can implement `await using` with a plain `Error`
 * carrying `error`/`suppressed`, so `instanceof SuppressedError` cannot be used.
 */
export function isSuppressedError(
	error: CaughtError,
): error is { error: unknown; suppressed: unknown } {
	return (
		isObjectLike(error) &&
		"error" in error &&
		"suppressed" in error &&
		// Callers guard the getter with try.
		"name" in error &&
		error.name === "SuppressedError"
	);
}

interface Cancellation {
	readonly reason: Error;
	readonly cleanupFailures: ReadonlyArray<CaughtError>;
}

/**
 * An AbortError, possibly suppressed by cleanup failures while unwinding it.
 * Collect those failures outermost first, without following arbitrary causes.
 */
export function cancellationOf(
	error: CaughtError,
	previous?: FailureStatus,
): Cancellation | undefined {
	const failures: Array<CaughtError> = [];
	const seen = new Set<object>();
	try {
		let current = error;
		while (!isAbortError(current)) {
			if (!isSuppressedError(current) || seen.has(current)) {
				return undefined;
			}
			seen.add(current);
			try {
				failures.push(current.error);
			} catch {
				// An unreadable cleanup must not hide the cancellation it suppressed.
				failures.push(new Error("[unreadable failure]"));
			}
			current = current.suppressed;
			// Core wrapped a failure already classified before postRun could mutate it.
			if (previous && Object.is(current, previous.error)) {
				return previous.cancellation;
			}
		}
		return { reason: current, cleanupFailures: failures };
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
		return undefined;
	}
}

/** Errors in how the CLI was called rather than in the work: exit 2, as `rg`, `grep`, and argparse do. */
const USAGE_ERROR_CODES: ReadonlySet<string> = /* @__PURE__ */ new Set([
	"PARSE",
	"VALIDATION",
	"COMMAND_NOT_FOUND",
]);

export interface FailureStatus {
	readonly error: CaughtError;
	readonly cancellation: Cancellation | undefined;
	readonly exitCode: number;
}

/** Decide presentation and status together, before a hook can mutate the error. */
export function failureStatus(error: CaughtError, previous?: FailureStatus): FailureStatus {
	// Dispatch rethrows after postRun. Reuse the original decision even for primitives like NaN.
	if (previous && Object.is(error, previous.error)) {
		return previous;
	}
	const cancellation = cancellationOf(error, previous);
	return {
		error,
		cancellation,
		exitCode: cancellation ? EXIT_CODE_CANCELLED : errorExitCode(error),
	};
}

/** The thrown value's own exitCode from 1 to 255, 2 for a usage error, else 1. */
function errorExitCode(error: CaughtError): number {
	try {
		// SAFETY: structural probe of an arbitrary thrown value; a throwing getter falls through to 1.
		const code = isObjectLike(error) ? (error as { exitCode?: unknown }).exitCode : undefined;
		if (typeof code === "number" && isExitCode(code) && code !== 0) {
			return code;
		}
		if (error instanceof CrustError && USAGE_ERROR_CODES.has(error.code)) {
			return 2;
		}
	} catch {
		// Not readable: the failure keeps the generic code.
	}
	return 1;
}
