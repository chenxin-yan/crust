---
"@crustjs/store": minor
"@crustjs/config": patch
"@crustjs/auth": patch
---

New entry `@crustjs/store/file`, for a package that owns a file's whole format: `lockedFile({ dirPath, name, format? })` keeps a whole file under the lock of `fileLock()`, and `strictFile({ dirPath, name, format?, timeoutMs? })` under the rules of `strictLock()`. Their verbs mean what they mean on a store: `read()` returns the file's object or `undefined`; `patch({ theme: "dark", legacy: undefined })` sets those keys, where `undefined` removes one, and keeps the file's other keys in their order; `update((current) => ({ ...current, count: 1 }))` writes the next whole document decided from the file under its lock, or nothing when it returns `undefined`; `remove()` deletes the file. Setting or returning only what the file already holds writes nothing: for JSON, values equal as JSON; with a format, the same values. The file is named, locked and written as a store's file is, and is bundled without the field code or the typed store's mutations.

`@crustjs/config` and `@crustjs/auth` keep their files with it. A CLI that uses `@crustjs/config` and no `createStore` is about 5 KB minified smaller, and one that uses `@crustjs/auth` about 4 KB; a config CLI that also has a typed store is about 1 KB larger, 2 KB when the store takes a lock. Saving a JSON config or credentials file that holds a number JSON cannot write back, such as `1e400`, under a key the package does not own is now refused instead of rewriting it as `null`.
