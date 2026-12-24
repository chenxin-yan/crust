import type { Duplex, Writable } from "node:stream";

/** Hand OpenTUI a stream double as the terminal's input. */
export function asReadStream(stream: Duplex): NodeJS.ReadStream {
	// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment, typescript/no-unsafe-type-assertion -- a tty.ReadStream needs a terminal's file descriptor; the double carries the fields its scenario reads (isTTY, setRawMode, data events)
	return stream as NodeJS.ReadStream;
}

/** Hand OpenTUI a stream double as the terminal's output. */
export function asWriteStream(stream: Writable): NodeJS.WriteStream {
	// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment, typescript/no-unsafe-type-assertion -- a tty.WriteStream needs a terminal's file descriptor; the double carries the isTTY/columns/rows fields OpenTUI reads, or runTui rejects before a renderer writes to it
	return stream as NodeJS.WriteStream;
}
