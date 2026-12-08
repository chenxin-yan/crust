---
"@crustjs/config": patch
---

`defineConfig()` now throws a `DEFINITION` error when `files.user` or `files.project`, or the default project name `<name>.config`, is empty or contains `/` or `\`, instead of reading and saving a file in another folder.
