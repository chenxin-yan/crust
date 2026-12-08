---
"@crustjs/prompts": patch
---

A cancelled prompt now always restores the terminal and rejects, even when a write to the output fails (such as with `EPIPE`) or disabling raw mode throws. The first such error replaces the cancellation reason.
