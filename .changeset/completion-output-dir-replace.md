---
"@crustjs/completion": patch
---

`completion <shell> --output-dir` writes each file as a new file and renames it into place, so a symbolic or hard link already at a generated name is replaced instead of having its target overwritten. A replaced file keeps its permissions. An error writing a file reads `Cannot write <file>: <reason>`, with the system error as its `cause`.
