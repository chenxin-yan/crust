---
"@crustjs/core": patch
"@crustjs/utils": patch
---

Avoid copying argv at each routing step. Prepare flag checks and Extension hook lists once per command tree, and create the snapshot projector only when an invocation reads a command. `execute()` with injected streams now also reports cancellation when a signal arrives during synchronous work.
