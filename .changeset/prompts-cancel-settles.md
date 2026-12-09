---
"@crustjs/prompts": patch
---

A cancelled prompt now always rejects, and attempts every step of restoring the terminal, even when a write to the output throws (such as `EPIPE`) or disabling raw mode throws. The first such error replaces the cancellation reason.
