---
"@crustjs/extensions": minor
---

**Breaking:** `didYouMean({ mode: "help" })` is now `didYouMean({ help: renderHelp })`, with `renderHelp` imported from `@crustjs/extensions`; `mode` is removed. A CLI that installs `didYouMean()` without `help()` no longer bundles the help renderer. `renderHelp` takes `output`, the stream the text is for: `renderHelp(command, path, { output: process.stderr })`.
