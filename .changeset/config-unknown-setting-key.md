---
"@crustjs/config": patch
---

`config.get(key)` and `config.set(values)` with a key that names no setting, as JavaScript or a widened type may pass, throw a `VALIDATION` `CrustError` naming the key and listing the settings, before anything is saved. They threw a `TypeError` from inside the package.
