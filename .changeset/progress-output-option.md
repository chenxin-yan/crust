---
"@crustjs/progress": minor
---

**Breaking:** `spinner()`, `progress()` and `progressGroup()` take the stream they draw on as `output`, as `@crustjs/style` and `@crustjs/prompts` do, instead of `sink`. Rename the key: `spinner({ message, sink })` becomes `spinner({ message, output })`. TypeScript reports a literal `sink` key, but an old `sink` key in an options object built elsewhere is ignored without an error, so the indicator falls back to its default stream: the ambient `withTerminalIO()` output, else standard error.
