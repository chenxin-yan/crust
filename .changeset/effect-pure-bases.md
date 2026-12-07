---
"@crustjs/effect": patch
---

A bundle keeps only the `@crustjs/effect` error classes and `HandlerInput` that it uses: importing `CrustParseError` alone, for example, is about 1–2 KB gzip smaller.
