---
"@crustjs/store": minor
"@crustjs/config": patch
"@crustjs/auth": patch
---

New `lockedFile({ dirPath, name, lock, format? })` keeps a whole file under a lock, for a document that fields do not describe. Its verbs mean what they mean on a store: `read()` returns the file's object or `undefined`; `patch({ theme: "dark", legacy: undefined })` sets those keys, where `undefined` removes one, and keeps the file's other keys in their order; `update((current) => ({ ...current, count: 1 }))` writes the next whole document decided from the file under its lock, or nothing when it returns `undefined`; `remove()` deletes the file. Setting or returning only what the file already holds writes nothing: for JSON, values equal as JSON; with a format, the same values. It is named, locked and written as a store's file is, takes the same `fileLock()` and `strictLock()`, and is bundled without the field code.

`@crustjs/config` and `@crustjs/auth` keep their files with it. A CLI that uses them and no `createStore` is about 5 KB minified smaller; one that also has a typed store is about 1 KB larger. Saving a JSON config or credentials file that holds a number JSON cannot write back, such as `1e400`, under a key the package does not own is now refused instead of rewriting it as `null`.
