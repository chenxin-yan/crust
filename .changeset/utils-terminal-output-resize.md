---
"@crustjs/utils": patch
---

`TerminalOutput` declares optional `on("resize", listener)` and `removeListener("resize", listener)` methods, which a terminal stream such as `process.stdout` has. `@crustjs/prompts` redraws a live prompt at the new width through them; an output without them is still a plain writer.
