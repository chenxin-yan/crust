---
"@crustjs/style": patch
---

Parse hex colors once per input and reuse the ANSI sequences in saved `fg()` and `bg()` chains while the color depth stays the same.
