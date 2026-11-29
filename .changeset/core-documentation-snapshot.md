---
"@crustjs/core": minor
---

Each `CommandDocumentation` entry from `buildCommandDocumentation()` (`@crustjs/core/tooling`) holds the Command Snapshot it documents as `snapshot`. A renderer that walks `children` reads a child's snapshot from the child instead of finding it again in its parent's `subCommands`. The field is enumerable, so `JSON.stringify` of an entry includes the snapshot.
