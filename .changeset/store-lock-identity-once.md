---
"@crustjs/store": patch
---

On Linux, `withLock` and strict stores read the process identity their lock records carry once per process instead of on every lock, which saves four file reads per lock.
