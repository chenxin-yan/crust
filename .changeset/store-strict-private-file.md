---
"@crustjs/store": minor
"@crustjs/auth": minor
---

**Breaking:** on Unix, a store with `strictLock()` now refuses to read a file that another user owns or that group or other users have any permission on, such as a credentials file restored from a backup with mode `0644`, also when the file cannot be opened, such as root's `0600` file. An operation that reads the file rejects with `PATH` (`details.reason: "file"`), `safeRead()` reports it as invalid, and `@crustjs/auth` throws `UnsafeStorageError`; run `chmod 600` on the file, or delete it. `reset()`, `write()` with `pruneUnknown`, and Auth's `resetCredentials()` without a `key` read nothing, so they still remove or replace it. A strict store's write no longer gives the new file the owner of the file it replaces: it is always the current user's.
