---
"@crustjs/style": patch
---

A bundle that uses `createPlainStyle()` or the bare color helpers (`red`, `bold`, …) without `createStyle()` or `link()` no longer includes color depth detection or the hyperlink escape sequence, about 0.2 KB gzip less, as in a CLI built with `help()`.
