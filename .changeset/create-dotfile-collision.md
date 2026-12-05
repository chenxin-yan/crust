---
"@crustjs/create": patch
---

`scaffold()` now throws an error naming both files when the copied directory holds a file and its `_` form, such as `.gitignore` and `_gitignore`, instead of silently keeping whichever it read last.
