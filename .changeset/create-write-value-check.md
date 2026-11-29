---
"@crustjs/create": patch
---

`scaffold()` rejects a `write` value that is not a string, such as `undefined` or `null` from an untyped caller, before anything is deleted or written. Before, the call failed with a Node TypeError, or silently kept the copied file when one existed at that path.
