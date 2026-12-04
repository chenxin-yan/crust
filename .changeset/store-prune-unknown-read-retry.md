---
"@crustjs/store": patch
---

A store with `pruneUnknown: true` no longer writes keys its `fields` do not declare when `write()`, `update()` or `patch()` is given them. On Windows, reading a store file that another process briefly holds open is retried for up to 2 seconds, as writing it already was, instead of failing with `IO`.
