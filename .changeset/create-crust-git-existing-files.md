---
"create-crust": patch
---

`create-crust --git` no longer commits files that were in the destination before it scaffolded. In a directory that already held files, it runs `git init` and stages and commits nothing; a new or empty directory still gets the initial commit.
