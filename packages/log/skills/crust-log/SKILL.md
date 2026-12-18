---
name: crust-log
description: Add structured diagnostics with @crustjs/log. Use for verbosity, child context, text versus JSON Lines, custom sinks and keeping command results clean.
---

# Route events separately from results

Check the installed `@crustjs/log` declarations. Pick the sink at the application's I/O boundary. The logger requires one. Keep stdout for the command's data.

- For people, `text()` adapts to its output. A pipe gets one severity-labeled line per event, not JSON. Turning color off on a terminal keeps its layout.
- For machine consumption, choose `jsonLines()` explicitly. Both built-ins default to stderr. To promise a pure JSON Lines stream, dedicate a writer to it; warnings or progress from other writers on stderr are still text.
- For capture or forwarding, supply a function. It gets the original values, including errors. Select safe fields at the call site rather than logging a whole request or relying on the sink to redact it.

```ts
import { createLogger, jsonLines, type LogEvent } from "@crustjs/log";

const events: LogEvent[] = [];
const captured = createLogger({ sink: (event) => events.push(event) });
captured.debug("Filtered out");
captured.info("Ready");
console.assert(events.length === 1 && events[0]?.message === "Ready");

const machine = createLogger({ sink: jsonLines(), level: "debug" });
const api = machine.child({ service: "api" });
api.info("Listening", { port: 3000 });
```

## Keep policy in the app

Map verbosity to `level` once. The default is `info`; `silent` filters everything. Use `child(fields)` for stable context and pass per-event values after the message. Fields merge shallowly: event overrides child, child overrides parent. Filtering skips the sink, not JavaScript argument evaluation. Logging an error does not throw it or set the command's exit status.

In a Crust app, create the logger in an application-owned Context using `text({ output: stderr })` with the setup's writer. Put verbosity flags there. The result renderer's `--json` is independent of the diagnostic sink.

Test policy with a capturing sink: send debug and info events, override one child field and check the next parent event is unchanged. Then inject a writer into `jsonLines`, log a message containing a newline, and parse each physical line independently. Confirm fields stay under `fields` and stdout contains only the result.
