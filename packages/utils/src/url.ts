/** Whether `value` is a WHATWG `URL` of this realm. */
export function isUrl(value: unknown): value is URL {
	// oxlint-disable-next-line @nkzw/no-instanceof -- This predicate accepts `URL` instances of this realm; checking `href`, `toStringTag`, or whether a value can be parsed would accept different inputs.
	return value instanceof URL;
}
