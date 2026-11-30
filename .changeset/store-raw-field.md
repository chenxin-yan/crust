---
"@crustjs/store": minor
---

A field can be `{ raw: true }`: `read()` returns its value as the file's format parsed it, typed `unknown`, with no default, coercion or check, and a mutation writes any value that survives a JSON round trip (`undefined` removes it). Combining `raw` with another key is a compile error and throws `DEFINITION`.

`StoreFileObject` is exported: an object as a store file holds it. A format's `stringify` now receives a `StoreFileObject` (it was typed `Record<string, unknown>`; the values are the same), and the store no longer treats what a format's `parse` returns as JSON: the fields it declares are checked, and every other key reaches `stringify` as `parse` returned it.
