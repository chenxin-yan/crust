---
name: crust-log
description: Use when adding structured diagnostics, verbosity controls, child loggers or JSON Lines sinks with @crustjs/log.
---

# Route events separately from results

Choose a sink at the I/O boundary. Keep stdout for the command's data.

- For people, `text()` adapts to its output. A pipe gets one severity-labeled line per event, not JSON. Turning color off on a terminal keeps its layout.
- For machine consumption, choose `jsonLines()` explicitly. Both built-ins default to stderr. To promise a pure JSON Lines stream, dedicate a writer to it; warnings or progress from other writers on stderr are still text.
- For capture or forwarding, supply a function. It gets the original values, including errors. Select safe fields at the call site rather than logging a whole request or relying on the sink to redact it.

```ts
import { createLogger, jsonLines } from "@crustjs/log";

const machine = createLogger({ sink: jsonLines(), level: "debug" });
const api = machine.child({ service: "api" });
api.info("Listening", { port: 3000 });
```

## Keep policy in the app

Map verbosity to `level` once. The default is `info`; `silent` filters everything. Use `child(fields)` for stable context and pass per-event values after the message. Fields merge shallowly: event overrides child, child overrides parent. Filtering skips the sink, not JavaScript argument evaluation. Logging an error does not throw it or set the command's exit status.

In Crust, put verbosity flags on a logging Context. Bind `text({ output: stderr })` or `jsonLines({ output: stderr })` to its setup writer. Otherwise the sink writes to process stderr and bypasses invocation capture. `--json` controls results, not diagnostics.

Test policy with a capturing sink: send debug and info events, override one child field and check the next parent event is unchanged. Then inject a writer into `jsonLines`, log a message containing a newline, and parse each physical line independently. Confirm fields stay under `fields` and stdout contains only the result.
