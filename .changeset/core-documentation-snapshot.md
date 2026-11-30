---
"@crustjs/core": minor
---

Each `CommandDocumentation` entry from `buildCommandDocumentation()` (`@crustjs/core/tooling`) holds the Command Snapshot it documents as `snapshot`. A renderer that walks `children` reads a child's snapshot from the child instead of finding it again in its parent's `subCommands`. The field is not enumerable: `JSON.stringify`, a spread, or an enumerable deep comparison of an entry shows what it showed before, so serializing documentation never reaches hidden commands or builds a lazy one.
