---
"@crustjs/store": minor
"@crustjs/extensions": patch
"@crustjs/config": patch
"@crustjs/auth": patch
---

`createStore` takes its lock as a value, and a store without one is bundled without the locking code: a one-field store costs about 12 KB minified instead of 22 KB.

- **Breaking:** `update()` and `patch()` exist only on a store with a lock. Import `fileLock` and pass `lock: fileLock()` to keep them, with the cross-process lock, the mutation queue, `{ signal }` and unknown-key preservation every store had before. A store without a lock has `read`, `safeRead`, `write` and `reset`: it replaces or removes its whole file atomically, writes only its declared keys, and of two writers the last wins.
- **Breaking:** `strict: true` and `lockTimeout` are now `lock: strictLock({ timeoutMs })`, with the same locking guarantees; on Unix it now also refuses to read a file that is not private. `pruneUnknown` is accepted only with a lock.
- New `safeRead()` on every store reports `{ status: "missing" }`, `{ status: "valid", config }` or `{ status: "invalid", error }` instead of throwing, so a caller can tell a file that is absent from one that is wrong. A link to nothing is `invalid`, not `missing`.
- New `required: true` on a core field: a file without the field is invalid, mutations reject leaving it out, and its type has no `undefined`.
- New `store.filePath`, the file's absolute path.

`telemetry()` keeps its saved preference in such a store instead of its own file code. A key it does not know beside a valid `telemetry` value is now ignored instead of making the file unreadable. `@crustjs/config` and the update notifier no longer carry the strict lock, about 6 KB minified less; the update notifier's cache takes no lock at all.
