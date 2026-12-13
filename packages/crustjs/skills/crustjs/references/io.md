# Separate data from presentation

## Pick the stdout contract

Return the actual data. A plain terminal invocation needs an explicit display; returning an object alone doesn't print a human view. Use the action's `stdout(text)` for a line, `stdout.write(text)` for exact framing, and `stderr(message)` for live diagnostics. Direct process and console writes bypass invocation capture.

For machine output install `json()` from `crustjs/extensions`. Check `rendersResult(stdout)` from `crustjs` **before** building a human view. The renderer's choice is independent of `stdout.isTTY`. For instance, a service list can return rows in every mode: when no renderer takes the result, print a table on a terminal and explicitly encode TSV on a pipe. Declare `@crustjs/format` directly for table layout and `@crustjs/style` for appearance if used. Bind styles to the actual writer.

- Return JSON data, converting dates to strings and avoiding class instances, cycles and non-finite numbers. A normal `undefined` result prints no JSON. Under `--json`, action stdout text without `.output()` moves to stderr. This is why merely printing JSON yourself is not a substitute for returning data.
- Add `.output(schema)` before the action when its result needs a checked contract. For a validating schema, its transformed output becomes the result; rejection is an `OUTPUT` failure. Under `--json`, successful data replaces human stdout text. Fallback text on failure or no data is bounded, so send important instructions directly to stderr.
- For incremental data, use an async generator action. Yield events and return the final result. Under `--json` read newline-delimited event records and a final result or in-stream error. A failure before the action starts goes to stderr instead. Cancellation can end a stream without a final record.

## Respect the input and exit boundaries

Check `stdin.isTTY` before waiting for piped data. Use `await stdin.text()` for bounded input or iterate `stdin.stream()` for chunks. Give stdin one consumer: `--input -` already reads it. Forward `signal` to pending work and let cancellation unwind cleanup.

Throw an actionable error for failure; don't also print it. Add a stable `code` for machine consumers. For a successful computation with a nonzero status (for example, differences found), use the action's `exitCode(n)` and return the result. `execute()` owns process status. Check text, pipe and JSON modes separately, including a failed invocation with clean stdout.
