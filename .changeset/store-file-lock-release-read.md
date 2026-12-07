---
"@crustjs/store": patch
---

A store that is not `strict` no longer leaves its lock file behind when reading it back on release fails for a moment: the read is tried again, as `withLock` already does, so the next write does not wait 10 seconds for the lock to look abandoned.
