---
"@crustjs/create": patch
---

`scaffold()` now throws on a `conflict` value other than `"abort"`, `"overwrite"`, or `"replace"`, such as a misspelling or `null` from JavaScript. Such a value used to overwrite existing files.
