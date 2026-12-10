---
"@crustjs/completion": patch
---

The zsh script offers a repeatable flag that has more than one spelling, such as `-v`/`--verbose` with `multiple: true`. It emitted an unquoted `*{-v,--verbose}` spec that zsh's completion system expanded as a filename pattern, so the flag disappeared or was replaced by a matching filename.
