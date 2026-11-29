---
"@crustjs/config": patch
---

`config.get(key)` and `config.set(values)` reject a key that names no declared setting, including an inherited object member such as `constructor` and a key set to `undefined` to remove it, with a `VALIDATION` `CrustError` naming the key and listing the declared settings. `set()` rejects it before it looks for or changes any file, so a key in the file that is not a setting is never removed, even when a settings group is changed after `defineConfig()`.

