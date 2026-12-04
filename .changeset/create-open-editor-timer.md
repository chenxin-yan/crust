---
"@crustjs/create": patch
---

The `open-editor` step clears its 500 ms timer when the editor exits or fails to launch, so a scaffolder no longer stays alive until that timer ends.
