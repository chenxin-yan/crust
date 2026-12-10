---
"@crustjs/prompts": patch
---

A prompt whose input ends, such as at end of file on stdin, now cancels with an `AbortError` once the keys already read are handled, instead of waiting forever. An input that closes before its end cancels the prompt at once, and one that fails rejects it at once with its error.
