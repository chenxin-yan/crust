---
"@crustjs/create": patch
---

The `open-editor` step no longer keeps the process alive for 500 ms after the editor has launched or failed, so a scaffolder exits as soon as its work is done.
