---
"@crustjs/utils": patch
---

`withAmbientTerminalIO()` creates its line-buffered output stream only when a prompt, spinner or other terminal code first reads it, so `run()` and `execute({ io })` calls that use none are faster.
