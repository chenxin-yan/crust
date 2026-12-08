---
"@crustjs/store": patch
---

`createStore` rejects with `PATH` a file name that ends in `.lock` or `.lock.recover`, such as `name: "notes"` with `format: { extension: "json.lock" }`: that file is another store's lock, which a write of that store could delete.
