---
"@crustjs/create": patch
---

`scaffold()` with `conflict: "overwrite"` now throws, also in a dry run, when a file it would overwrite is a hard link to another file, a FIFO, or a device. It used to write through a hard link, changing the file under its other name, and could block forever opening a FIFO.
