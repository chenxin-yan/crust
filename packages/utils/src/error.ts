/** Narrows a caught Node.js system error to its stable errno contract. */
export function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
	return error instanceof Error && "code" in error && typeof error.code === "string";
}

/**
 * The key of an Error's own details as JSON data, such as an HTTP status, for output that presents
 * errors as data (`json()` prints them as `details` beside the message of an error that is not a
 * `CrustError`). Opt-in, so no field of another library's error, which may hold a credential, is
 * printed. A registered symbol: an error set it with any copy of this package.
 */
export const errorDetails: unique symbol = Symbol.for("crustjs.error.details");
