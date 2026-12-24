import { createLogger, jsonLines, text } from "../src/index.ts";
import type { LogEvent, LogSink } from "../src/index.ts";

// @ts-expect-error The destination is always the caller's decision.
createLogger({});

const sinks: Array<LogSink> = [text(), jsonLines({ output: process.stderr })];
const log = createLogger({
	sink(event: LogEvent) {
		// @ts-expect-error Event fields cannot be reassigned by a sink.
		event.fields.port = 8080;
		// @ts-expect-error Levels are immutable.
		event.level = "error";
		for (const sink of sinks) {
			sink(event);
		}
	},
});
log.child({ service: "api" }).info("Listening", { port: 3000 });
// @ts-expect-error Errors belong in the fields, not in place of the message.
log.error(new Error("failed"));
