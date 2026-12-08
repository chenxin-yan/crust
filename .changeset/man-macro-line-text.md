---
"@crustjs/man": patch
---

A manual page keeps `.group()` titles, flag spellings, `valueName` and `date` on their macro line: line breaks in them become spaces and backslashes are escaped, so they no longer start a new mdoc line or a roff escape.
