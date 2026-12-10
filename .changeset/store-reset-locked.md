---
"@crustjs/store": patch
---

`reset()` on a store with `fileLock()` that finds no store directory when it takes the lock now completes without deleting anything, instead of deleting the file without the lock, which could remove a file another process had just written.
