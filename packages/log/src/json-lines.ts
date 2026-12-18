import { entries } from "./logger.ts";
import type { LogSink } from "./logger.ts";
import { errorText, escapeControls, safeValue, writeLine } from "./sink.ts";
import type { SinkOptions } from "./sink.ts";

function describeError(error: Error) {
	return { name: errorText(error, "name"), message: errorText(error, "message") };
}

/** One JSON object per event. Fields never share the event's namespace. */
export function jsonLines({ output }: SinkOptions = {}): LogSink {
	return ({ level, message, fields }) => {
		const data = Object.fromEntries(
			entries(fields).map(([key, value]) => [key, safeValue(value, describeError)]),
		);
		writeLine(output, escapeControls(JSON.stringify({ level, message, fields: data })));
	};
}
