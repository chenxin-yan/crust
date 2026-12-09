---
"@crustjs/prompts": minor
---

**Breaking:** `editor({ initial })` is now `editor({ content })`, the text the file starts with. An options object held in a variable can still compile with the old key and opens an empty file, so search option builders too.
