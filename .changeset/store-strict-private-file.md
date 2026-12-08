---
"@crustjs/store": patch
"@crustjs/auth": patch
---

On Unix, a store with `strictLock()` now refuses an existing file that another user owns or that group or other users have any permission on, such as a credentials file restored from a backup with mode `0644`. Every operation rejects with `PATH` (`details.reason: "file"`), and `@crustjs/auth` with `UnsafeStorageError`, before reading the file; run `chmod 600` on it, or delete it.
