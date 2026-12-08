---
"@crustjs/store": patch
---

`createStore` rejects with `PATH` a file name that ends in `.lock` or `.lock.recover`, such as `name: "notes"` with `format: { extension: "json.lock" }`, and on Windows the same name with trailing dots or spaces, or with a `:`. A `.lock` file is another store's lock, which a write of that store could delete; a `.lock.recover` file would block that store's strict lock until its timeout.
