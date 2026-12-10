---
"@crustjs/style": minor
---

**Breaking:** `createStyle` and `createPlainStyle` take `output`, the stream the text is written to: `createPlainStyle({ output: process.stderr })`. `overrides.isTTY` is removed; write `output: { isTTY }` instead. A stream is a terminal only when its `isTTY` is `true`; without `output`, `process.stdout` still decides.
