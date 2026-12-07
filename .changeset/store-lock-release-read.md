---
"@crustjs/store": patch
---

`withLock` and strict stores no longer leave their lock file behind when reading it back on release fails for a moment: the read is tried again, and a read that keeps failing rejects with `IO` instead of returning as if the lock were released.
