---
"@crustjs/core": patch
---

Building a `COMMAND_NOT_FOUND` `CrustError` no longer throws a `TypeError` when its details are a proxy that refuses to have `parentCommand` hidden. The details are kept as given, as frozen details already were.
