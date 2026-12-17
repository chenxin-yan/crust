---
"@crustjs/prompts": minor
---

**Breaking:** Prompt `default` values are interactive suggestions only. When `canPrompt()` is false, prompts now reject with `NonInteractiveError` instead of returning a default, including `confirm({ default: true })`. Pass a supplied answer as `initial` to skip interaction but keep validation, or choose an unattended fallback in your own code. Crust argument and flag defaults are unchanged.
