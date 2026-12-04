---
"@crustjs/extensions": patch
---

`didYouMean()` breaks ties between suggestions without `localeCompare`, so a mistyped command no longer loads ICU collation: about 69 M fewer instructions on Node. Ties now go to the name first in code-unit order, which differs from before wherever locale collation and code-unit order disagree, such as letter case, punctuation (`a-b` and `a_b`) and non-ASCII letters.
