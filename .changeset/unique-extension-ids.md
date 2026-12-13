---
"@crustjs/core": patch
---

Register each Extension id only once per app. `.extend()` now rejects duplicates within a call or across calls instead of replacing an Extension and removing flags an action relies on. If you configured an Extension by registering it again, register only the configured version.
