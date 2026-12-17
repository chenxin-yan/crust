---
"crustjs": minor
---

**Breaking:** Use integer exit codes from 0 to 255 for actions and `onResult` decisions. Other values now fail the invocation instead of letting the shell truncate the code (for example, 256 became success). A thrown error's `exitCode` overrides the default only for integers from 1 to 255. Return counts as data rather than using them as exit codes.
