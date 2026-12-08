---
"@crustjs/openapi": patch
---

A built CLI's generated command with a `confirm` message no longer sends its request when the handle it runs with has no `.onConfirm()` handler: it fails with `not confirmed` and sends nothing.
