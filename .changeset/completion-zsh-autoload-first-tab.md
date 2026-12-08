---
"@crustjs/completion": patch
---

The zsh script completes on the first Tab when autoloaded from `$fpath` for a CLI whose name holds `-` or `.`, such as `my-cli`; that first Tab only registered the completion before.
