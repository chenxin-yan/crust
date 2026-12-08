---
"@crustjs/store": minor
"@crustjs/auth": minor
---

**Breaking:** on Unix, a store with `strictLock()` now refuses to read a file that another user owns or that group or other users have any permission on, such as a credentials file restored from a backup with mode `0644`. `read()`, and `update()`, `patch()` and `write()` (without `pruneUnknown`), which read the file first, reject with `PATH` (`details.reason: "file"`), also when the file cannot be opened, such as root's `0600` file, `safeRead()` reports it as invalid, and `@crustjs/auth` throws `UnsafeStorageError`; run `chmod 600` on the file, or delete it. `reset()` still removes it. A strict store's write no longer gives the new file the owner of the file it replaces: it is always the current user's.
