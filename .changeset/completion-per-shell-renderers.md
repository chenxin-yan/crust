---
"@crustjs/completion": patch
---

`renderBashCompletion()`, `renderZshCompletion()`, `renderFishCompletion()` and `renderPowerShellCompletion()` now bundle only their own shell's template, about 5 KB gzip less for a program that renders one shell. A CLI built with `crust build` no longer carries the extension's build hook.
