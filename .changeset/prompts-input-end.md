---
"@crustjs/prompts": patch
---

A prompt whose input ends or closes, such as at end of file on stdin, now cancels with an `AbortError` once the keys already read are handled, instead of waiting forever. An input that fails rejects the prompt with its error.
