---
"@crustjs/core": patch
---

A Context setup that reads its dependencies without awaiting them, for example by spreading `ctx`, no longer crashes the process with an unhandled rejection when one of those dependencies fails. Neither does an `onError` hook that reads a Context without awaiting it after a failure before the command runs.
