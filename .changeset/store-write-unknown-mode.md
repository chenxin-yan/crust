---
"@crustjs/store": patch
---

A write that cannot read the current file's owner and mode, for a reason other than the file not existing, now rejects with `IO` and leaves the file as it was, instead of replacing it with the default permissions.
