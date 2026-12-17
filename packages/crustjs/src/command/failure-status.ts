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

export function isAbortError(error: CaughtError): error is Error {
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

/** The cancellation the process stdout writer throws once its reader is gone (`cli | head`). */
export function stdoutClosed(error: CaughtError): Error | undefined {
	try {
		// The action's own `await using` may have failed while unwinding it: the cancellation is the suppressed side.
		const seen = new Set<object>();
		let current = error;
		while (isSuppressedError(current) && !seen.has(current)) {
			seen.add(current);
			current = current.suppressed;
		}
		if (isAbortError(current) && current.cause === "SIGPIPE") {
			return current;
		}
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
	}
	return undefined;
}

/**
 * A failure is cancellation when it is an `AbortError`, or a `SuppressedError` whose
 * `suppressed` side is cancellation: cleanup that failed while unwinding it. Returns
 * those cleanup failures (outermost first), or `undefined` when it is not cancellation.
 */
export function cancellationCleanupFailures(error: CaughtError): Array<CaughtError> | undefined {
	const failures: Array<CaughtError> = [];
	const seen = new Set<object>();
	try {
		let current = error;
		while (!isAbortError(current)) {
			if (!isSuppressedError(current) || seen.has(current)) {
				return undefined;
			}
			seen.add(current);
			failures.push(current.error);
			current = current.suppressed;
		}
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
		return undefined;
	}
	return failures;
}

/** Errors in how the CLI was called rather than in the work: exit 2, as `rg`, `grep`, and argparse do. */
const USAGE_ERROR_CODES: ReadonlySet<string> = /* @__PURE__ */ new Set([
	"PARSE",
	"VALIDATION",
	"COMMAND_NOT_FOUND",
]);

/**
 * The exit code of a failed invocation: `cancelledExitCode` for cancellation, the thrown
 * value's own `exitCode` from 1 to 255 (e.g. a child process error), `2` for a usage error, else `1`.
 */
export function failureExitCode(
	error: CaughtError,
	cancelledExitCode: number = EXIT_CODE_CANCELLED,
): number {
	if (cancellationCleanupFailures(error) !== undefined) {
		return cancelledExitCode;
	}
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
