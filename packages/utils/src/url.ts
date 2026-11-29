/** Whether `value` is a WHATWG `URL` of this realm. */
export function isUrl(value: unknown): value is URL {
	// SAFETY: `URL` has no brand check such as `Array.isArray`; `instanceof` is the only one the platform offers.
	return value instanceof URL;
}
