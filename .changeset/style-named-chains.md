---
"@crustjs/style": patch
---

Skip color depth detection when applying named styles such as `style.bold.cyan()`. The default `style` still checks the terminal on each call.
