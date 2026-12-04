---
"@crustjs/extensions": patch
---

`didYouMean()` breaks ties between suggestions without `localeCompare`, so a mistyped command no longer loads ICU collation: about 69 M fewer instructions on Node. Ties now go to the name first in code-unit order, which differs from before only for names that differ in letter case or use non-ASCII letters.
