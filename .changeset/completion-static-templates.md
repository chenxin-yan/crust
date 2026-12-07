---
"@crustjs/completion": patch
---

`renderBashCompletion()`, `renderZshCompletion()`, `renderFishCompletion()` and `renderPowerShellCompletion()` import their shell's template statically: a bundle that renders one shell is about 200 bytes gzip smaller.
