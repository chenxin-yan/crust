---
"@crustjs/store": patch
"@crustjs/auth": patch
---

Paths are checked as the docs say: an app name of `.` or `..` is rejected by the directory helpers and by `createAuth()`, a Windows-style `dirPath` such as `C:\dir` is no longer accepted outside Windows, and `withLock` rejects a relative path with `PATH` instead of locking relative to the working directory. On Windows, a path rooted on the current drive, such as `\dir`, counts as relative for `dirPath`, `withLock` and the directory helpers.
