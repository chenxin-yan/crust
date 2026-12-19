---
"@crustjs/prompts": patch
---

Prompts now restore the terminal and reject with `signal.reason` if the signal aborts during setup or the first render, instead of waiting for input.
