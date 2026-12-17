---
"crustjs": patch
---

Register `onResult(handler)` from `crustjs/extensions` once to set default exit codes and share a fallback printer across commands. An explicit action exit code wins. A result renderer or the command's `.print()` skips the printer without skipping the handler.
