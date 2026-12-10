---
"@crustjs/prompts": patch
---

A cancelled prompt now always rejects, and attempts every step of restoring the terminal, even when a write to the output throws (such as `EPIPE`) or disabling raw mode throws. When drawing the cancelled frame (`renderCancelled`) or restoring the terminal throws, the prompt rejects with a `SuppressedError` whose `error` is the first such error and whose `suppressed` is the cancellation reason, so a Crust command cancelled with Ctrl+C still exits 130 and reports the cleanup failure. A prompt that fails, such as when `render` throws, and then fails to restore the terminal rejects the same way, with its own error as `suppressed`.
