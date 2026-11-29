---
"@crustjs/effect": patch
---

A `CrustError` whose code has no tagged class, one an application adds by augmenting `CrustErrorDetailsMap`, is no longer wrapped as `CrustCommandNotFoundError`. `fromCrustError()` throws it unchanged, and `tryCrust()` turns it into a defect, which `handler()` rethrows as the original error.
