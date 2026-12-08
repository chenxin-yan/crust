---
"@crustjs/prompts": minor
---

**Breaking:** `editor({ initial })` is now `editor({ content })`. On the seven prompts that take it, `initial` skips interaction; the editor's option only seeds the file, and `editor()` still opens the editor and still needs a terminal. Replace `initial` with `content` wherever options for `editor()` are built. An options object held in a variable can still compile with the old key and opens an empty file, so search for it.
