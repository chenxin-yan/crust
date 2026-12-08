import type { Duplex } from "node:stream";

/** Hand OpenTUI a stream double as the terminal's input. */
export function asReadStream(stream: Duplex): NodeJS.ReadStream {
	// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a tty.ReadStream needs a terminal's file descriptor; the double carries the fields its scenario reads (isTTY, setRawMode, data events)
	return stream as NodeJS.ReadStream;
}
