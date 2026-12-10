---
"@crustjs/store": minor
"@crustjs/config": minor
---

**Breaking:** `createStore`, and so `@crustjs/config`, throw `PATH` for a file name that ends in `.lock` or `.lock.recover`, in any case, such as `name: "notes"` with `format: { extension: "json.lock" }`; on Windows, also for such a name followed by dots or spaces, or one with a `:`. Such a file belongs to another store's lock, which a write of that store could delete. To upgrade, stop the processes that write the file, change `extension` to an accepted one, and move the file to match, such as `notes.json.lock` to `notes.json` for `extension: "json"`.
