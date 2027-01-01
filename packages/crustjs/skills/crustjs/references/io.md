# Separate data from presentation

## Pick the stdout contract

Use `stdout()` for direct writes. Returning data alone doesn't print it: supply `.print()` for text or a renderer for machine output. Return text from the printer for a line, or use its `stdout.write(chunk)` for exact framing. Send live status with the action's `stderr()`. Direct process and console writes bypass invocation capture.

- For machine output install `json()` from `crustjs/extensions`. Under `--json`, the renderer skips the printer and moves action and Context stdout writes to stderr. Return JSON data, converting dates to strings and avoiding class instances, cycles and non-finite numbers. An ordinary `undefined` result prints no JSON.
- Piping alone never selects JSON. In `.print((rows, { stdout }) => …)`, check `stdout.isTTY` to choose a table for terminals and TSV for pipes. Declare `@crustjs/format` directly for table layout and `@crustjs/style` for appearance if used. Bind styles to the actual writer.
- Add `.result(schema)` before the action when its result needs a checked contract. The printer and programmatic caller receive the transformed value; rejection is an `OUTPUT` failure. Use `.result(declareResult<T>())` for compile-time checking only.
- Show live progress to people with `stderr()` or `@crustjs/progress`. For programs that need intermediate data, use an async generator action. A `yield` alone writes to neither stream with the default text output. A custom Renderer can present each event. `execute()` streams without retaining events. `run()` and `runCommand()` capture them, so use them for bounded calls. `postRun` receives no event history. Yield events and return the final result. Under `--json` read newline-delimited event records and a final result or in-stream error. Failures before the action starts or after the result go to stderr. Cancellation can end a stream without a final record. Always check the exit status.

## Report advice without changing results

Destructure `report` alongside `stderr` in actions, Context setups and Extension hooks with I/O. Import `defineDiagnostic` from `crustjs`, not a standalone reporter. Give each definition a stable literal code and a `notice` or `warning` level. Keep secrets out of the message and JSON details.

```ts
import { defineCommand, defineDiagnostic, run } from "crustjs";

export const truncated = defineDiagnostic("TRUNCATED", (limit: number) => ({
	level: "warning",
	message: `Showing only the first ${limit} items.`,
	details: { limit },
}));

export const list = defineCommand("list").action(({ report }) => {
	const items = ["api", "web", "worker"];
	const limit = 2;
	if (items.length > limit) {
		report(truncated(limit));
	}
	return { items: items.slice(0, limit), hasMore: items.length > limit };
});

const outcome = await run(list, []);
export const limits = outcome.diagnostics
	.filter(truncated.is)
	.map((record) => record.details.limit);
```

Export the factory directly to share it across packages. TypeScript infers `DiagnosticFactory`, including recursive details. Use the original factory's `.is()` for typed capture, not a code comparison. Validate external JSON separately. Under `--json`, each diagnostic is a JSON line on stderr, which can also contain raw writes. A Renderer can implement `diagnostic(record)`; otherwise `diag` gets the message and a newline. Don't mirror logs or turn advice into events.

## Respect the input and exit boundaries

Check `stdin.isTTY` before waiting for piped data. Use `await stdin.text()` for bounded input or iterate `stdin.stream()` for chunks. Give stdin one consumer: [`jsonInput()`](extensions.md) consumes it for `--input -`. Forward `signal` to pending work and let cancellation unwind cleanup.

Throw an actionable `Error` for application failures. Reserve `CrustError` for the framework. Don't print the error twice or call `process.exit()`: that bypasses cleanup. When callers need to recognize a failure, use `defineError(code, make)` from `crustjs` and throw `new` instances. Return a public `message`, optional JSON object `details`, optional `exitCode` (default 1) and optional private `cause` from `make`. Use a stable identifier for `code`; `--json` publishes it with the message and details. Narrow a failed `run()` outcome's `unknown` error with `instanceof` and the original constructor.

For a successful computation with a nonzero status (for example, differences found), use the action's `exitCode(n)` and return the result. Action and result decision codes must be integers from 0 to 255; thrown errors can override the failure status with 1 to 255. `execute()` owns process status. Check text, pipe and JSON modes separately, including a failed invocation with clean stdout.
