---
"@crustjs/core": patch
---

A program that imports only part of `@crustjs/core` no longer bundles the values other modules created as they loaded (the keys a Command Snapshot reads, the output stream prototype, the empty owned-keys record, the Context symbols). A bundle that imports only `CrustError` goes from 1,463 to 573 bytes minified.
