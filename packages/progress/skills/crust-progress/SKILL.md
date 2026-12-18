---
name: crust-progress
description: Add spinners, progress bars or concurrent task indicators with @crustjs/progress. Use when progress corrupts piped output, overlaps or survives cancellation.
---

# Match the indicator to the work

Check the installed `@crustjs/progress` declarations. Choose by who knows when the work ends:

- **One promise, unknown duration:** put the work inside `task` and await `spinner`. Return its result from the task. The spinner prints a final line and forwards the result or failure. A caught error that turns into a normal return will look like success.

```ts
import { spinner } from "@crustjs/progress";

await spinner({
	message: "Building",
	task: async ({ updateMessage }) => {
		updateMessage("Running checks");
	},
});
```

- **Known total:** create `progress({ total, message })`, call `start()` once and `advance(1)` per completed unit, not per scheduled unit. For an unknown total with an external lifecycle use `spinner({ message })` without a task. Stop handles explicitly on every exit path. Use `stop("error", message)` and propagate failure; an unconditional bare `stop()` in cleanup reports success.
- **Concurrent work:** one `progressGroup()` owns the display. Allocate a handle per job with `group.add({ total, message })`, start and stop each independently. Separate live bars compete for one row. Bound active jobs to fit the screen.

## Protect the output stream

Keep progress on stderr (the default). Set `output` on the indicator or group for an alternate writer. Avoid raw writes over an active frame. Pass the same `signal` to the indicator and the underlying operation: stopping the animation does not cancel the work. If the host handles SIGINT itself, `sigint: false` leaves cleanup to the host.

Inject a writer with `isTTY: false` and `write(text)`. Check only the final message arrives, without redraws, and that a rejected task still rejects. On a terminal check a long label and interrupt mid-task: the cursor must return and no timer should keep the process alive.
