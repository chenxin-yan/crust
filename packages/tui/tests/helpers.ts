import type { Duplex } from "node:stream";

/** Hand OpenTUI a stream double as the terminal's input. */
export function asReadStream(stream: Duplex): NodeJS.ReadStream {
	// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a tty.ReadStream needs a terminal's file descriptor; the double carries the fields its scenario reads (isTTY, setRawMode, data events)
	return stream as NodeJS.ReadStream;
}

/** The value, or an error that names what was missing. */
export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}
