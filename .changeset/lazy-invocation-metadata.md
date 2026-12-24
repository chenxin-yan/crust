---
"crustjs": patch
---

Reading command flags in a built CLI no longer runs documentation callbacks. Reading a parent's metadata also skips unused child snapshots. Full snapshots and validated builds still check every placement.
