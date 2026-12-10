---
"@crustjs/store": patch
---

A store's temporary write file is named `.<random UUID>.tmp`, without the store file's name, so a store whose file name is near the filesystem's 255-byte limit can be written.
