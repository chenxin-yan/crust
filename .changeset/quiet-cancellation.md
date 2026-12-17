---
"crustjs": minor
---

**Breaking:** `execute()` now skips Extension `onError` hooks on cancellation, including when disposal fails while unwinding an `AbortError`. A generic error printer can no longer hide cleanup failures: they go to `Renderer.cleanup` or stderr. If you want to print an interruption message, do it in the operation that was cancelled.
