---
"@crustjs/store": patch
---

A `dirPath` whose last folder ends in `.json`, such as `configDir("acme.json")`, is accepted: the store no longer refuses it as a file's path.
