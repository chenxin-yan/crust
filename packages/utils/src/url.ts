/** Whether `value` is a WHATWG `URL` of this realm. */
export function isUrl(value: unknown): value is URL {
	// oxlint-disable-next-line @nkzw/no-instanceof -- `URL` has no brand check such as `Array.isArray`; `instanceof` is the only test the platform offers.
	return value instanceof URL;
}
